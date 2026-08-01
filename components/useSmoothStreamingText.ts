"use client";

import { useCallback, useEffect, useRef, useState } from "react";

export type SmoothStreamingText = {
  text: string;
  append: (delta: string) => void;
  replace: (value: string) => void;
  clear: () => void;
  current: () => string;
};

/**
 * Realtime transcript events arrive in uneven network bursts. This hook keeps
 * the authoritative text in a ref and reveals it at an adaptive, even cadence
 * so React rendering never mirrors those bursts directly.
 */
export function useSmoothStreamingText(
  charactersPerSecond = 46,
  adaptiveCatchUp = true,
): SmoothStreamingText {
  const [text, setText] = useState("");
  const targetRef = useRef("");
  const displayedRef = useRef("");
  const frameRef = useRef<number | null>(null);
  const animateRef = useRef<(time: number) => void>(() => undefined);
  const previousTimeRef = useRef(0);
  const characterBudgetRef = useRef(0);

  const animate = useCallback((time: number) => {
    if (!previousTimeRef.current) previousTimeRef.current = time;
    const elapsed = Math.min((time - previousTimeRef.current) / 1000, 0.08);
    previousTimeRef.current = time;

    const remaining = targetRef.current.length - displayedRef.current.length;
    if (remaining <= 0) {
      frameRef.current = null;
      previousTimeRef.current = 0;
      characterBudgetRef.current = 0;
      return;
    }

    const catchUpMultiplier = adaptiveCatchUp
      ? remaining > 90 ? 5 : remaining > 48 ? 3.2 : remaining > 22 ? 1.8 : 1
      : 1;
    characterBudgetRef.current += elapsed * charactersPerSecond * catchUpMultiplier;
    const characterCount = Math.floor(characterBudgetRef.current);

    if (characterCount > 0) {
      characterBudgetRef.current -= characterCount;
      const nextLength = Math.min(
        displayedRef.current.length + characterCount,
        targetRef.current.length,
      );
      displayedRef.current = targetRef.current.slice(0, nextLength);
      setText(displayedRef.current);
    }

    frameRef.current = window.requestAnimationFrame(animateRef.current);
  }, [adaptiveCatchUp, charactersPerSecond]);

  useEffect(() => {
    animateRef.current = animate;
  }, [animate]);

  const ensureAnimation = useCallback(() => {
    if (frameRef.current === null) {
      frameRef.current = window.requestAnimationFrame(animateRef.current);
    }
  }, []);

  const append = useCallback((delta: string) => {
    if (!delta) return;
    targetRef.current += delta;
    ensureAnimation();
  }, [ensureAnimation]);

  const replace = useCallback((value: string) => {
    const next = value || "";
    targetRef.current = next;

    // Final transcription can occasionally revise an earlier partial. Avoid a
    // distracting delete-and-retype animation in that rare case.
    if (!next.startsWith(displayedRef.current)) {
      displayedRef.current = next;
      setText(next);
      return;
    }
    ensureAnimation();
  }, [ensureAnimation]);

  const clear = useCallback(() => {
    if (frameRef.current !== null) window.cancelAnimationFrame(frameRef.current);
    frameRef.current = null;
    previousTimeRef.current = 0;
    characterBudgetRef.current = 0;
    targetRef.current = "";
    displayedRef.current = "";
    setText("");
  }, []);

  const current = useCallback(() => targetRef.current, []);

  useEffect(() => () => {
    if (frameRef.current !== null) window.cancelAnimationFrame(frameRef.current);
  }, []);

  return { text, append, replace, clear, current };
}
