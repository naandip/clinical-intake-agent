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

    // Keep long bursts from turning into a sudden typewriter sprint. A small,
    // capped catch-up is enough to stay close to the audio without visibly
    // changing speed when a large transcript delta arrives.
    const catchUpMultiplier =
      remaining > 120 ? 1.55 : remaining > 60 ? 1.32 : remaining > 28 ? 1.14 : 1;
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
  }, [charactersPerSecond]);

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

    // A final transcript can revise earlier partials. Settle it in place so the
    // caption can pause briefly before becoming a stable history turn.
    if (frameRef.current !== null) window.cancelAnimationFrame(frameRef.current);
    frameRef.current = null;
    previousTimeRef.current = 0;
    characterBudgetRef.current = 0;
    displayedRef.current = next;
    setText(next);
  }, []);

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
