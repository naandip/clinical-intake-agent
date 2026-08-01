"use client";

import { forwardRef, useImperativeHandle } from "react";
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
  adaptiveCatchUp?: boolean;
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
  adaptiveCatchUp = true,
  charactersPerSecond,
  placeholder,
  streaming,
}, ref) {
  const { text, append, replace, clear, current } = useSmoothStreamingText(
    charactersPerSecond,
    adaptiveCatchUp,
  );

  useImperativeHandle(ref, () => ({ append, replace, clear, current }), [
    append,
    clear,
    current,
    replace,
  ]);

  return (
    <p
      aria-hidden={active ? undefined : true}
      className={`${text ? "has-caption" : "caption-placeholder"} ${active ? "caption-active" : "caption-inactive"}`}
    >
      {active ? text || placeholder : null}
      {active && text && streaming && <i className="caption-caret" />}
    </p>
  );
});
