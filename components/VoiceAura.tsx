"use client";

import {
  Check,
  LoaderCircle,
  Mic,
  MicOff,
  Volume2,
} from "lucide-react";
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
  connecting: [106, 117, 132],
  listening: [39, 177, 155],
  thinking: [103, 102, 220],
  speaking: [238, 116, 90],
  ended: [111, 124, 128],
  complete: [44, 152, 111],
  error: [205, 91, 75],
};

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
      const centerX = width / 2;
      const centerY = height / 2;
      const analyser = phase === "speaking" ? outputAnalyser.current : inputAnalyser.current;

      let rawLevel = 0;
      if (analyser && !muted) {
        if (frequencyData.length !== analyser.frequencyBinCount) {
          frequencyData = new Uint8Array(analyser.frequencyBinCount);
        }
        analyser.getByteFrequencyData(frequencyData);
        const usefulBins = Math.max(1, Math.floor(frequencyData.length * 0.58));
        let energy = 0;
        for (let index = 0; index < usefulBins; index += 1) {
          const normalized = frequencyData[index] / 255;
          energy += normalized * normalized;
        }
        rawLevel = Math.min(1, Math.sqrt(energy / usefulBins) * 2.15);
      }

      const idleEnergy = phase === "thinking" || phase === "connecting" ? 0.08 : 0.035;
      smoothedLevel += (Math.max(rawLevel, idleEnergy) - smoothedLevel) * 0.14;
      const [red, green, blue] = PHASE_COLORS[phase];
      const clock = reduceMotion ? 0 : time / 1000;
      const baseRadius = Math.min(width, height) * 0.19;

      context.clearRect(0, 0, width, height);

      const glow = context.createRadialGradient(
        centerX,
        centerY,
        baseRadius * 0.15,
        centerX,
        centerY,
        baseRadius * 2.35,
      );
      glow.addColorStop(0, `rgba(${red}, ${green}, ${blue}, ${0.22 + smoothedLevel * 0.2})`);
      glow.addColorStop(0.48, `rgba(${red}, ${green}, ${blue}, 0.08)`);
      glow.addColorStop(1, `rgba(${red}, ${green}, ${blue}, 0)`);
      context.fillStyle = glow;
      context.fillRect(0, 0, width, height);

      for (let layer = 4; layer >= 0; layer -= 1) {
        const radius = baseRadius * (0.9 + layer * 0.17);
        const movement = 3 + smoothedLevel * (20 - layer * 1.8);
        context.beginPath();
        for (let step = 0; step <= 180; step += 1) {
          const angle = (step / 180) * Math.PI * 2;
          const ripple =
            Math.sin(angle * 3 + clock * (1.05 + layer * 0.08)) * movement * 0.48 +
            Math.sin(angle * 7 - clock * 1.45 + layer) * movement * 0.22 +
            Math.cos(angle * 2 + clock * 0.55) * movement * 0.18;
          const currentRadius = radius + ripple;
          const x = centerX + Math.cos(angle) * currentRadius;
          const y = centerY + Math.sin(angle) * currentRadius;
          if (step === 0) context.moveTo(x, y);
          else context.lineTo(x, y);
        }
        context.closePath();
        context.fillStyle = `rgba(${red}, ${green}, ${blue}, ${0.018 + layer * 0.013})`;
        context.fill();
        context.strokeStyle = `rgba(${red}, ${green}, ${blue}, ${0.16 - layer * 0.018})`;
        context.lineWidth = layer === 0 ? 1.7 : 1;
        context.stroke();
      }

      const barCount = 54;
      for (let index = 0; index < barCount; index += 1) {
        const angle = (index / barCount) * Math.PI * 2 - Math.PI / 2;
        const sample = frequencyData.length
          ? frequencyData[Math.floor((index / barCount) * frequencyData.length * 0.52)] / 255
          : 0;
        const barEnergy = muted ? 0 : Math.max(sample, smoothedLevel * 0.36);
        const inner = baseRadius * 1.3;
        const length = 3 + barEnergy * 17;
        context.beginPath();
        context.moveTo(
          centerX + Math.cos(angle) * inner,
          centerY + Math.sin(angle) * inner,
        );
        context.lineTo(
          centerX + Math.cos(angle) * (inner + length),
          centerY + Math.sin(angle) * (inner + length),
        );
        context.strokeStyle = `rgba(${red}, ${green}, ${blue}, ${0.18 + barEnergy * 0.55})`;
        context.lineWidth = 2;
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
      <span className="voice-aura-core">
        {muted ? <MicOff size={24} /> : phase === "speaking" ? (
          <Volume2 size={25} />
        ) : phase === "complete" ? (
          <Check size={26} />
        ) : phase === "thinking" || phase === "connecting" ? (
          <LoaderCircle size={24} className="spin" />
        ) : <Mic size={24} />}
      </span>
    </div>
  );
}
