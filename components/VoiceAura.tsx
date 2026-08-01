"use client";

import { useEffect, useRef, type MutableRefObject } from "react";

export type AuraPhase =
  | "connecting"
  | "listening"
  | "thinking"
  | "speaking"
  | "ended"
  | "complete"
  | "error";

type VoiceAuraProps = {
  phase: AuraPhase;
  muted?: boolean;
  inputAnalyser: MutableRefObject<AnalyserNode | null>;
  outputAnalyser: MutableRefObject<AnalyserNode | null>;
};

const PHASE_COLORS: Record<AuraPhase, [number, number, number]> = {
  connecting: [112, 118, 174],
  listening: [22, 139, 116],
  thinking: [111, 105, 186],
  speaking: [206, 96, 76],
  ended: [113, 126, 126],
  complete: [37, 139, 103],
  error: [190, 79, 64],
};

/**
 * A horizontal, audio-reactive wave inspired by LiveKit's voice-agent Wave UI.
 * It reuses the app's existing Web Audio analysers, so the voice transport stays
 * unchanged while the speaking/listening state becomes easier to read at a glance.
 */
export function VoiceAura({
  phase,
  muted = false,
  inputAnalyser,
  outputAnalyser,
}: VoiceAuraProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    const context = canvas?.getContext("2d");
    if (!canvas || !context) return;

    let animationFrame = 0;
    let smoothedLevel = 0;
    let frequencyData = new Uint8Array(128);
    const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    const resize = () => {
      const bounds = canvas.getBoundingClientRect();
      const scale = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.max(1, Math.round(bounds.width * scale));
      canvas.height = Math.max(1, Math.round(bounds.height * scale));
      context.setTransform(scale, 0, 0, scale, 0, 0);
    };

    const observer = new ResizeObserver(resize);
    observer.observe(canvas);
    resize();

    const draw = (time: number) => {
      const bounds = canvas.getBoundingClientRect();
      const width = bounds.width;
      const height = bounds.height;
      const centerY = height / 2;
      const usingOutput = phase === "speaking";
      const analyser = usingOutput ? outputAnalyser.current : inputAnalyser.current;
      const inputIsMuted = muted && !usingOutput;

      let rawLevel = 0;
      if (analyser && !inputIsMuted) {
        if (frequencyData.length !== analyser.frequencyBinCount) {
          frequencyData = new Uint8Array(analyser.frequencyBinCount);
        }
        analyser.getByteFrequencyData(frequencyData);
        const usefulBins = Math.max(1, Math.floor(frequencyData.length * 0.56));
        let energy = 0;
        for (let index = 0; index < usefulBins; index += 1) {
          const normalized = frequencyData[index] / 255;
          energy += normalized * normalized;
        }
        rawLevel = Math.min(1, Math.sqrt(energy / usefulBins) * 2.25);
      }

      const restingEnergy = inputIsMuted || phase === "ended" || phase === "complete"
        ? 0.018
        : phase === "thinking" || phase === "connecting"
          ? 0.11
          : 0.045;
      smoothedLevel += (Math.max(rawLevel, restingEnergy) - smoothedLevel) * 0.14;

      const [red, green, blue] = PHASE_COLORS[phase];
      const clock = reduceMotion ? 0 : time / 1000;
      const barCount = Math.max(34, Math.min(76, Math.floor(width / 8)));
      const spacing = width / barCount;
      const maxBarHeight = Math.max(16, height * 0.64);

      context.clearRect(0, 0, width, height);
      context.strokeStyle = `rgba(${red}, ${green}, ${blue}, 0.12)`;
      context.lineWidth = 1;
      context.beginPath();
      context.moveTo(0, centerY);
      context.lineTo(width, centerY);
      context.stroke();

      for (let index = 0; index < barCount; index += 1) {
        const sampleIndex = Math.min(
          frequencyData.length - 1,
          Math.floor((index / barCount) * frequencyData.length * 0.52),
        );
        const sample = analyser && !inputIsMuted ? frequencyData[sampleIndex] / 255 : 0;
        const envelope = 0.34 + Math.sin((index / Math.max(1, barCount - 1)) * Math.PI) * 0.66;
        const motion = reduceMotion
          ? 0.35
          : 0.35 + (Math.sin(index * 0.58 + clock * 3.15) + 1) * 0.16;
        const energy = Math.min(1, sample * 1.2 + smoothedLevel * motion);
        const barHeight = 3 + maxBarHeight * envelope * energy;
        const x = spacing * index + spacing / 2;

        context.beginPath();
        context.moveTo(x, centerY - barHeight / 2);
        context.lineTo(x, centerY + barHeight / 2);
        context.strokeStyle = `rgba(${red}, ${green}, ${blue}, ${0.28 + energy * 0.68})`;
        context.lineWidth = Math.max(2, Math.min(4, spacing * 0.42));
        context.lineCap = "round";
        context.stroke();
      }

      animationFrame = window.requestAnimationFrame(draw);
    };

    animationFrame = window.requestAnimationFrame(draw);
    return () => {
      observer.disconnect();
      window.cancelAnimationFrame(animationFrame);
    };
  }, [inputAnalyser, muted, outputAnalyser, phase]);

  return (
    <div className={`voice-aura voice-aura-${phase}`} aria-hidden="true">
      <canvas ref={canvasRef} />
    </div>
  );
}
