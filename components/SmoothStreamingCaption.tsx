"use client";

import { forwardRef, useEffect, useImperativeHandle, useRef } from "react";
import { useSmoothStreamingText } from "@/components/useSmoothStreamingText";

export type SmoothStreamingCaptionHandle = {
  append: (delta: string) => void;
  replace: (value: string) => void;
  clear: () => void;
  current: () => string;
};

type SmoothStreamingCaptionProps = {
  active: boolean;
  charactersPerSecond: number;
  placeholder: string;
  streaming: boolean;
};

/**
 * Keeps high-frequency caption animation below the session component boundary.
 * Only this paragraph renders as buffered characters advance; the visualizer,
 * note ledger, controls, and realtime event handler remain untouched.
 */
export const SmoothStreamingCaption = forwardRef<
  SmoothStreamingCaptionHandle,
  SmoothStreamingCaptionProps
>(function SmoothStreamingCaption({
  active,
  charactersPerSecond,
  placeholder,
  streaming,
}, ref) {
  const { text, append, replace, clear, current } = useSmoothStreamingText(
    charactersPerSecond,
  );
  const paragraphRef = useRef<HTMLParagraphElement | null>(null);

  useEffect(() => {
    const paragraph = paragraphRef.current;
    if (paragraph) paragraph.scrollTop = paragraph.scrollHeight;
  }, [text]);

  useImperativeHandle(ref, () => ({ append, replace, clear, current }), [
    append,
    clear,
    current,
    replace,
  ]);

  return (
    <p
      ref={paragraphRef}
      aria-hidden={active ? undefined : true}
      className={`${text ? "has-caption" : "caption-placeholder"} ${active ? "caption-active" : "caption-inactive"}`}
    >
      {active ? text || placeholder : null}
      {active && text && streaming && <i className="caption-caret" />}
    </p>
  );
});
