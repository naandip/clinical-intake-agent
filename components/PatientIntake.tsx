"use client";

import {
  AlertTriangle,
  ArrowRight,
  AudioLines,
  Check,
  CheckCircle2,
  ClipboardCheck,
  Headphones,
  LockKeyhole,
  Mic,
  MicOff,
  PhoneOff,
  RefreshCw,
  ShieldCheck,
  Sparkles,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  INTAKE_FIELD_DEFINITIONS,
  INTAKE_FIELD_MAP,
  type IntakeChange,
  type IntakeFieldKey,
  type Patient,
} from "@/lib/intake";
import type { VoiceProvider } from "@/lib/voice-provider";
import { VoiceAura, type AuraPhase } from "@/components/VoiceAura";
import {
  SmoothStreamingCaption,
  type SmoothStreamingCaptionHandle,
} from "@/components/SmoothStreamingCaption";

type VoicePhase = "idle" | AuraPhase;
type Speaker = "patient" | "agent";

type SessionTurn = {
  id: string;
  speaker: Speaker;
  text: string;
};

type RealtimeEvent = {
  type?: string;
  delta?: string;
  transcript?: string;
  item_id?: string;
  response_id?: string;
  call_id?: string;
  name?: string;
  arguments?: string;
  error?: { message?: string };
  item?: Record<string, unknown>;
  response?: { output?: Array<Record<string, unknown>> };
};

type RealtimeSessionBootstrap = {
  provider: VoiceProvider;
  token: string;
  callsUrl: string;
  iceServers: RTCIceServer[];
  session?: Record<string, unknown>;
};

const OPENAI_RESPONSE_GRACE_MS = 320;
const CAPTION_SETTLE_MS = 180;

const phaseCopy: Record<AuraPhase, { label: string; detail: string }> = {
  connecting: { label: "Joining your intake", detail: "Setting up a private voice session" },
  listening: { label: "Listening", detail: "Take your time—I won’t rush you" },
  thinking: { label: "Taking that in", detail: "I’ll respond when you’re finished" },
  speaking: { label: "Nursai is speaking", detail: "You can interrupt at any time" },
  ended: { label: "Conversation paused", detail: "Everything captured so far is saved" },
  complete: { label: "Intake ready", detail: "Your care team can review it now" },
  error: { label: "Connection interrupted", detail: "Your captured notes are still safe" },
};

function parseJson<T>(value: string | undefined, fallback: T): T {
  if (!value) return fallback;
  try {
    return JSON.parse(value) as T;
  } catch {
    return fallback;
  }
}

async function responseJson<T>(response: Response): Promise<T> {
  const body = (await response.json()) as T & { error?: string };
  if (!response.ok) throw new Error(body.error || "The request could not be completed.");
  return body;
}

async function waitForIceGathering(peer: RTCPeerConnection, timeoutMs = 2_000) {
  if (peer.iceGatheringState === "complete") return;

  await new Promise<void>((resolve) => {
    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timeout);
      peer.removeEventListener("icegatheringstatechange", handleStateChange);
      resolve();
    };
    const handleStateChange = () => {
      if (peer.iceGatheringState === "complete") finish();
    };
    const timeout = window.setTimeout(finish, timeoutMs);
    peer.addEventListener("icegatheringstatechange", handleStateChange);
  });
}

function withOptimisticChanges(patient: Patient, changes: IntakeChange[]): Patient {
  const fieldMap = new Map(patient.fields.map((field) => [field.fieldKey, field]));
  let displayName = patient.displayName;
  let dateOfBirth = patient.dateOfBirth;
  let pronouns = patient.pronouns;
  let primaryConcern = patient.primaryConcern;

  for (const change of changes) {
    const definition = INTAKE_FIELD_MAP[change.field];
    if (!definition) continue;
    const existing = fieldMap.get(change.field);
    const value = change.value?.trim() || "";
    const nextValue = change.operation === "retract"
      ? ""
      : change.operation === "append" && existing?.value
        ? `${existing.value}; ${value}`
        : value;
    fieldMap.set(change.field, {
      patientId: patient.id,
      fieldKey: change.field,
      section: definition.section,
      label: definition.label,
      value: nextValue,
      evidence: change.evidence,
      certainty: change.certainty,
      updatedAt: new Date().toISOString(),
    });
    if (change.field === "full_name" && nextValue) displayName = nextValue;
    if (change.field === "date_of_birth") dateOfBirth = nextValue || null;
    if (change.field === "pronouns") pronouns = nextValue || null;
    if (change.field === "reason_for_visit" && nextValue) primaryConcern = nextValue;
  }

  const fields = Array.from(fieldMap.values());
  return {
    ...patient,
    displayName,
    dateOfBirth,
    pronouns,
    primaryConcern,
    completedFields: fields.filter((field) => field.value.trim()).length,
    fields,
  };
}

export function PatientIntake() {
  const [phase, setPhase] = useState<VoicePhase>("idle");
  const [patient, setPatient] = useState<Patient | null>(null);
  const [activeSpeaker, setActiveSpeaker] = useState<Speaker>("agent");
  const [turns, setTurns] = useState<SessionTurn[]>([]);
  const [captionFinalized, setCaptionFinalized] = useState<Record<Speaker, boolean>>({
    patient: true,
    agent: false,
  });
  const [error, setError] = useState("");
  const [micMuted, setMicMuted] = useState(false);
  const [recentFields, setRecentFields] = useState<Set<IntakeFieldKey>>(new Set());

  const peerRef = useRef<RTCPeerConnection | null>(null);
  const channelRef = useRef<RTCDataChannel | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const audioContextRef = useRef<AudioContext | null>(null);
  const audioSourcesRef = useRef<MediaStreamAudioSourceNode[]>([]);
  const silentGainRef = useRef<GainNode | null>(null);
  const inputAnalyserRef = useRef<AnalyserNode | null>(null);
  const outputAnalyserRef = useRef<AnalyserNode | null>(null);
  const patientIdRef = useRef("");
  const endingRef = useRef(false);
  const completedRef = useRef(false);
  const providerRef = useRef<VoiceProvider>("openai");
  const sessionConfiguredRef = useRef(false);
  const responseGraceTimerRef = useRef<number | null>(null);
  const captionSettleTimersRef = useRef<Record<Speaker, number | null>>({
    patient: null,
    agent: null,
  });
  const captionGenerationRef = useRef<Record<Speaker, number>>({ patient: 0, agent: 0 });
  const processedCallsRef = useRef(new Set<string>());
  const savedTranscriptRef = useRef(new Set<string>());
  const eventHandlerRef = useRef<(event: RealtimeEvent) => void>(() => undefined);
  const transcriptFeedRef = useRef<HTMLDivElement | null>(null);
  const patientCaptionRef = useRef<SmoothStreamingCaptionHandle | null>(null);
  const agentCaptionRef = useRef<SmoothStreamingCaptionHandle | null>(null);

  const sendEvent = useCallback((event: Record<string, unknown>) => {
    const channel = channelRef.current;
    if (channel?.readyState === "open") channel.send(JSON.stringify(event));
  }, []);

  const clearResponseGrace = useCallback(() => {
    if (responseGraceTimerRef.current !== null) {
      window.clearTimeout(responseGraceTimerRef.current);
      responseGraceTimerRef.current = null;
    }
  }, []);

  const scheduleOpenAIResponse = useCallback(() => {
    clearResponseGrace();
    responseGraceTimerRef.current = window.setTimeout(() => {
      responseGraceTimerRef.current = null;
      if (!endingRef.current && channelRef.current?.readyState === "open") {
        sendEvent({ type: "response.create" });
      }
    }, OPENAI_RESPONSE_GRACE_MS);
  }, [clearResponseGrace, sendEvent]);

  const attachAnalyser = useCallback(async (
    stream: MediaStream,
    target: { current: AnalyserNode | null },
  ) => {
    const AudioContextConstructor = window.AudioContext;
    const context = audioContextRef.current || new AudioContextConstructor();
    audioContextRef.current = context;
    if (context.state === "suspended") await context.resume();

    if (!silentGainRef.current) {
      const gain = context.createGain();
      gain.gain.value = 0;
      gain.connect(context.destination);
      silentGainRef.current = gain;
    }

    const source = context.createMediaStreamSource(stream);
    const analyser = context.createAnalyser();
    analyser.fftSize = 256;
    analyser.minDecibels = -88;
    analyser.maxDecibels = -18;
    analyser.smoothingTimeConstant = 0.78;
    source.connect(analyser);
    analyser.connect(silentGainRef.current);
    audioSourcesRef.current.push(source);
    target.current = analyser;
  }, []);

  const addTurn = useCallback((speaker: Speaker, text: string, id: string) => {
    const trimmed = text.trim();
    if (!trimmed) return;
    const turnId = id || `${speaker}-${trimmed}`;
    setTurns((current) => {
      const existingIndex = current.findIndex((turn) => turn.id === turnId);
      if (existingIndex >= 0) {
        const next = [...current];
        next[existingIndex] = { id: turnId, speaker, text: trimmed };
        return next;
      }
      return [...current, { id: turnId, speaker, text: trimmed }].slice(-8);
    });
  }, []);

  const recordTranscript = useCallback((speaker: Speaker, text: string, id: string) => {
    const patientId = patientIdRef.current;
    const trimmed = text.trim();
    const transcriptId = `${speaker}:${id || trimmed}`;
    if (!trimmed) return;
    addTurn(speaker, trimmed, id);
    if (!patientId || savedTranscriptRef.current.has(transcriptId)) return;
    savedTranscriptRef.current.add(transcriptId);
    void fetch(`/api/patients/${encodeURIComponent(patientId)}/transcript`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ speaker, text: trimmed }),
    });
  }, [addTurn]);

  const settleTranscript = useCallback((speaker: Speaker, text: string, id: string) => {
    const caption = speaker === "patient" ? patientCaptionRef.current : agentCaptionRef.current;
    caption?.replace(text);
    const generation = captionGenerationRef.current[speaker];
    const existingTimer = captionSettleTimersRef.current[speaker];
    if (existingTimer !== null) window.clearTimeout(existingTimer);
    captionSettleTimersRef.current[speaker] = window.setTimeout(() => {
      captionSettleTimersRef.current[speaker] = null;
      recordTranscript(speaker, text, id);
      if (captionGenerationRef.current[speaker] === generation) {
        setCaptionFinalized((current) => ({ ...current, [speaker]: true }));
      }
    }, CAPTION_SETTLE_MS);
  }, [recordTranscript]);

  const replyToTool = useCallback((callId: string, output: Record<string, unknown>) => {
    sendEvent({
      type: "conversation.item.create",
      item: {
        type: "function_call_output",
        call_id: callId,
        output: JSON.stringify(output),
      },
    });
    sendEvent({ type: "response.create" });
  }, [sendEvent]);

  const beginConversation = useCallback(() => {
    if (sessionConfiguredRef.current) return;
    sessionConfiguredRef.current = true;
    setPhase("thinking");
    sendEvent({
      type: "conversation.item.create",
      item: {
        type: "message",
        role: "user",
        content: [{
          type: "input_text",
          text: "The patient is ready. Begin now with your brief welcome, then ask for their full name.",
        }],
      },
    });
    sendEvent({ type: "response.create" });
  }, [sendEvent]);

  const handleToolCall = useCallback(async (
    callId: string,
    name: string,
    argumentString: string,
  ) => {
    if (!callId || processedCallsRef.current.has(callId)) return;
    processedCallsRef.current.add(callId);
    const patientId = patientIdRef.current;

    try {
      if (name === "patch_intake") {
        const args = parseJson<{ changes?: IntakeChange[] }>(argumentString, {});
        const changes = Array.isArray(args.changes) ? args.changes : [];
        const keys = new Set(changes.map((change) => change.field));

        // Show captured details immediately; the durable response reconciles it.
        setPatient((current) => current ? withOptimisticChanges(current, changes) : current);
        setRecentFields(keys);
        window.setTimeout(() => setRecentFields(new Set()), 1800);

        const response = await fetch(`/api/patients/${encodeURIComponent(patientId)}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ changes }),
        });
        const result = await responseJson<{ patient: Patient }>(response);
        setPatient(result.patient);
        replyToTool(callId, {
          ok: true,
          captured_fields: changes.map((change) => change.field),
          completed_fields: result.patient.completedFields,
          total_fields: result.patient.totalFields,
        });
        return;
      }

      if (name === "complete_intake") {
        const args = parseJson<Record<string, unknown>>(argumentString, {});
        const response = await fetch(`/api/patients/${encodeURIComponent(patientId)}/complete`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            summary: args.summary,
            suggestedSpecialty: args.suggested_specialty,
            routingReason: args.routing_reason,
            urgency: args.urgency,
          }),
        });
        const result = (await response.json()) as {
          patient?: Patient;
          error?: string;
          missingFields?: IntakeFieldKey[];
        };
        if (!response.ok) {
          replyToTool(callId, {
            ok: false,
            error: result.error || "The intake is missing required details.",
            missing_fields: result.missingFields || [],
          });
          return;
        }
        if (!result.patient) throw new Error("The completed patient record was missing.");
        completedRef.current = true;
        setPatient(result.patient);
        replyToTool(callId, { ok: true, intake_status: "ready_for_clinician" });
        return;
      }

      replyToTool(callId, { ok: false, error: "Unknown tool." });
    } catch (toolError) {
      const message = toolError instanceof Error ? toolError.message : "Tool call failed.";
      setError(message);
      replyToTool(callId, { ok: false, error: message });
    }
  }, [replyToTool]);

  const handleRealtimeEvent = useCallback((event: RealtimeEvent) => {
    const type = event.type || "";
    const responseOutput = event.response?.output;
    const responseHasTool = Array.isArray(responseOutput) && responseOutput.some(
      (item) => item.type === "function_call",
    );

    if (type === "session.updated") beginConversation();

    if (type === "response.done" && Array.isArray(responseOutput)) {
      for (const item of responseOutput) {
        if (item.type === "function_call") {
          void handleToolCall(
            String(item.call_id || ""),
            String(item.name || ""),
            String(item.arguments || "{}"),
          );
        }
      }
    }

    if (type === "input_audio_buffer.speech_started") {
      clearResponseGrace();
      captionGenerationRef.current.patient += 1;
      setActiveSpeaker("patient");
      setPhase("listening");
      setCaptionFinalized({ patient: false, agent: true });
      patientCaptionRef.current?.clear();
      agentCaptionRef.current?.clear();
    } else if (type === "input_audio_buffer.speech_stopped") {
      setPhase("thinking");
      if (providerRef.current === "openai") scheduleOpenAIResponse();
    } else if (type === "conversation.item.input_audio_transcription.delta") {
      setActiveSpeaker("patient");
      if (event.delta) patientCaptionRef.current?.append(event.delta);
    } else if (type === "conversation.item.input_audio_transcription.completed") {
      const transcript = event.transcript || patientCaptionRef.current?.current() || "";
      settleTranscript("patient", transcript, event.item_id || "");
    } else if (
      type === "response.output_audio_transcript.delta" ||
      type === "response.audio_transcript.delta"
    ) {
      setActiveSpeaker("agent");
      setPhase("speaking");
      setCaptionFinalized((current) => current.agent
        ? { ...current, agent: false }
        : current);
      if (event.delta) agentCaptionRef.current?.append(event.delta);
    } else if (
      type === "response.output_audio_transcript.done" ||
      type === "response.audio_transcript.done"
    ) {
      const transcript = event.transcript || agentCaptionRef.current?.current() || "";
      settleTranscript("agent", transcript, event.item_id || event.response_id || "");
    } else if (type === "response.created") {
      captionGenerationRef.current.agent += 1;
      setActiveSpeaker("agent");
      agentCaptionRef.current?.clear();
      setCaptionFinalized((current) => ({ ...current, agent: false }));
      setPhase("thinking");
    } else if (type === "output_audio_buffer.started") {
      setActiveSpeaker("agent");
      setPhase("speaking");
    } else if (type === "output_audio_buffer.stopped") {
      setPhase(completedRef.current ? "complete" : "listening");
    } else if (type === "response.done" && !responseHasTool && completedRef.current) {
      setPhase("complete");
    } else if (type === "response.function_call_arguments.done") {
      void handleToolCall(event.call_id || "", event.name || "", event.arguments || "{}");
    } else if (type === "response.output_item.done" && event.item?.type === "function_call") {
      void handleToolCall(
        String(event.item.call_id || ""),
        String(event.item.name || ""),
        String(event.item.arguments || "{}"),
      );
    } else if (type === "error") {
      setError(event.error?.message || "The voice session reported an error.");
    }
  }, [
    beginConversation,
    clearResponseGrace,
    handleToolCall,
    scheduleOpenAIResponse,
    settleTranscript,
  ]);

  useEffect(() => {
    eventHandlerRef.current = handleRealtimeEvent;
  }, [handleRealtimeEvent]);

  useEffect(() => {
    transcriptFeedRef.current?.scrollTo({ top: 0, behavior: "smooth" });
  }, [activeSpeaker, captionFinalized.agent, captionFinalized.patient, turns.length]);

  const closeConnections = useCallback(() => {
    endingRef.current = true;
    clearResponseGrace();
    for (const speaker of ["patient", "agent"] as const) {
      const timer = captionSettleTimersRef.current[speaker];
      if (timer !== null) window.clearTimeout(timer);
      captionSettleTimersRef.current[speaker] = null;
    }
    channelRef.current?.close();
    peerRef.current?.close();
    streamRef.current?.getTracks().forEach((track) => track.stop());
    audioSourcesRef.current.forEach((source) => source.disconnect());
    inputAnalyserRef.current?.disconnect();
    outputAnalyserRef.current?.disconnect();
    silentGainRef.current?.disconnect();
    void audioContextRef.current?.close();
    if (audioRef.current) audioRef.current.srcObject = null;
    channelRef.current = null;
    peerRef.current = null;
    streamRef.current = null;
    audioSourcesRef.current = [];
    inputAnalyserRef.current = null;
    outputAnalyserRef.current = null;
    silentGainRef.current = null;
    audioContextRef.current = null;
  }, [clearResponseGrace]);

  useEffect(() => () => closeConnections(), [closeConnections]);

  useEffect(() => {
    if (phase === "complete") closeConnections();
  }, [closeConnections, phase]);

  const startIntake = useCallback(async () => {
    setError("");
    setTurns([]);
    setCaptionFinalized({ patient: true, agent: false });
    setMicMuted(false);
    setActiveSpeaker("agent");
    patientCaptionRef.current?.clear();
    agentCaptionRef.current?.clear();
    setPhase("connecting");
    endingRef.current = false;
    completedRef.current = false;
    sessionConfiguredRef.current = false;
    providerRef.current = "openai";
    processedCallsRef.current.clear();
    savedTranscriptRef.current.clear();

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
      });
      streamRef.current = stream;
      await attachAnalyser(stream, inputAnalyserRef);

      const patientResponse = await fetch("/api/patients", { method: "POST" });
      const patientResult = await responseJson<{ patient: Patient }>(patientResponse);
      setPatient(patientResult.patient);
      patientIdRef.current = patientResult.patient.id;

      const settingsResponse = await fetch("/api/settings/voice-provider", { cache: "no-store" });
      const settings = await responseJson<{ provider: VoiceProvider }>(settingsResponse);
      providerRef.current = settings.provider;

      let sessionResult: RealtimeSessionBootstrap;
      if (settings.provider === "inworld") {
        const tokenResponse = await fetch("/api/inworld/session", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ patientId: patientResult.patient.id }),
        });
        const inworldSession = await responseJson<Omit<RealtimeSessionBootstrap, "provider">>(tokenResponse);
        if (!inworldSession.token || !inworldSession.callsUrl || !inworldSession.session) {
          throw new Error("The Inworld voice session configuration was incomplete.");
        }
        sessionResult = { provider: "inworld", ...inworldSession };
      } else {
        const tokenResponse = await fetch("/api/realtime/token", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ patientId: patientResult.patient.id }),
        });
        const tokenResult = await responseJson<{ value: string }>(tokenResponse);
        if (!tokenResult.value) throw new Error("The OpenAI voice session credential was missing.");
        sessionResult = {
          provider: "openai",
          token: tokenResult.value,
          callsUrl: "https://api.openai.com/v1/realtime/calls",
          iceServers: [],
        };
      }

      const peer = new RTCPeerConnection({ iceServers: sessionResult.iceServers || [] });
      peerRef.current = peer;
      stream.getTracks().forEach((track) => peer.addTrack(track, stream));
      peer.ontrack = (trackEvent) => {
        const remoteStream = trackEvent.streams[0] || new MediaStream([trackEvent.track]);
        if (audioRef.current) audioRef.current.srcObject = remoteStream;
        void attachAnalyser(remoteStream, outputAnalyserRef);
      };
      peer.onconnectionstatechange = () => {
        if (!endingRef.current && ["failed", "disconnected"].includes(peer.connectionState)) {
          setError("The live voice connection was interrupted. Your captured notes are saved.");
          setPhase("error");
        }
      };

      const channel = peer.createDataChannel("oai-events");
      channelRef.current = channel;
      channel.onmessage = (message) => {
        eventHandlerRef.current(parseJson<RealtimeEvent>(String(message.data), {}));
      };
      channel.onopen = () => {
        if (sessionResult.provider === "inworld" && sessionResult.session) {
          setPhase("thinking");
          sendEvent({
            type: "session.update",
            session: sessionResult.session,
          });
        } else {
          beginConversation();
        }
      };

      const offer = await peer.createOffer();
      await peer.setLocalDescription(offer);
      if (sessionResult.provider === "inworld") await waitForIceGathering(peer);
      const localSdp = sessionResult.provider === "inworld"
        ? peer.localDescription?.sdp || offer.sdp
        : offer.sdp;
      if (!localSdp) throw new Error("The browser could not create a WebRTC offer.");

      const sdpResponse = await fetch(sessionResult.callsUrl, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${sessionResult.token}`,
          "Content-Type": "application/sdp",
        },
        body: localSdp,
      });
      if (!sdpResponse.ok) {
        const message = await sdpResponse.text();
        const providerName = sessionResult.provider === "openai" ? "OpenAI" : "Inworld";
        throw new Error(message || `${providerName} could not establish the voice call.`);
      }
      const contentType = sdpResponse.headers.get("content-type") || "";
      const answerSdp = contentType.includes("application/json")
        ? ((await sdpResponse.json()) as { sdp?: string }).sdp
        : await sdpResponse.text();
      if (!answerSdp) throw new Error("The voice provider returned an empty WebRTC answer.");
      await peer.setRemoteDescription({ type: "answer", sdp: answerSdp });
    } catch (startError) {
      closeConnections();
      setError(
        startError instanceof DOMException && startError.name === "NotAllowedError"
          ? "Microphone access is needed for a voice intake. Allow access and try again."
          : startError instanceof Error
            ? startError.message
            : "The voice intake could not start.",
      );
      setPhase("error");
    }
  }, [attachAnalyser, beginConversation, closeConnections, sendEvent]);

  const endConversation = useCallback(() => {
    closeConnections();
    setPhase(completedRef.current ? "complete" : "ended");
  }, [closeConnections]);

  const resetIntake = useCallback(() => {
    closeConnections();
    patientIdRef.current = "";
    sessionConfiguredRef.current = false;
    providerRef.current = "openai";
    setPatient(null);
    setTurns([]);
    setCaptionFinalized({ patient: true, agent: true });
    setError("");
    setMicMuted(false);
    patientCaptionRef.current?.clear();
    agentCaptionRef.current?.clear();
    setPhase("idle");
  }, [closeConnections]);

  const toggleMicrophone = useCallback(() => {
    const nextMuted = !micMuted;
    streamRef.current?.getAudioTracks().forEach((track) => {
      track.enabled = !nextMuted;
    });
    setMicMuted(nextMuted);
  }, [micMuted]);

  const fieldsBySection = useMemo(() => {
    const values = new Map(patient?.fields.map((field) => [field.fieldKey, field]));
    return INTAKE_FIELD_DEFINITIONS.reduce<Record<string, Array<{
      key: IntakeFieldKey;
      label: string;
      value: string;
    }>>>((groups, definition) => {
      groups[definition.section] ??= [];
      const field = values.get(definition.key);
      groups[definition.section].push({
        key: definition.key,
        label: definition.label,
        value: field?.value || "",
      });
      return groups;
    }, {});
  }, [patient]);

  const progress = patient
    ? Math.round((patient.completedFields / patient.totalFields) * 100)
    : 0;
  const active = phase !== "idle" && ["connecting", "listening", "thinking", "speaking"].includes(phase);
  const auraPhase: AuraPhase = phase === "idle" ? "listening" : phase;
  const patientPlaceholder = micMuted ? "Your microphone is muted" : "Go ahead—I’m listening";
  const agentPlaceholder = phase === "connecting" ? "Joining the conversation…" : "One moment…";

  if (phase === "idle") {
    return (
      <section className="patient-lobby page-shell">
        <div className="lobby-copy">
          <span className="product-kicker"><span /> Private voice intake</span>
          <h1>Just talk.<br /><em>We’ll organize the rest.</em></h1>
          <p>
            A calm conversation that asks the right follow-ups and quietly prepares
            a useful note for your care team.
          </p>
          <button className="lobby-start-button" type="button" onClick={startIntake}>
            Start voice intake <ArrowRight size={19} />
          </button>
          <div className="lobby-assurance">
            <span><LockKeyhole size={14} /> Private session</span>
            <span><Headphones size={14} /> No typing</span>
            <span><ShieldCheck size={14} /> Clinician reviewed</span>
          </div>
        </div>

        <div className="lobby-demo" aria-label="Voice session preview">
          <div className="lobby-demo-topbar">
            <span><span className="live-dot" /> Nursai intake</span>
            <small>Preview</small>
          </div>
          <div className="lobby-aura-wrap">
            <VoiceAura
              phase="listening"
              inputAnalyser={inputAnalyserRef}
              outputAnalyser={outputAnalyserRef}
            />
            <div className="lobby-agent-state"><strong>Listening</strong><span>Take your time</span></div>
          </div>
          <div className="lobby-caption-preview">
            <span>Nursai</span>
            <p>Before we begin, what’s your full name?</p>
          </div>
          <div className="lobby-control-preview">
            <span><Mic size={17} /></span>
            <div><i /><i /><i /><i /><i /><i /><i /></div>
            <span><AudioLines size={17} /></span>
          </div>
        </div>

        <div className="lobby-steps">
          <div><span>01</span><strong>Speak naturally</strong><p>Pause, add context, or correct anything.</p></div>
          <div><span>02</span><strong>See what’s captured</strong><p>Notes appear without interrupting your flow.</p></div>
          <div><span>03</span><strong>Review together</strong><p>Nursai confirms the important details before finishing.</p></div>
        </div>
        <p className="medical-note">
          <AlertTriangle size={14} /> If you may be having a medical emergency, call local emergency services now.
        </p>
      </section>
    );
  }

  if (phase === "complete" || phase === "ended") {
    const intakeComplete = phase === "complete" && patient?.status === "ready";
    const capturedSections = Object.entries(fieldsBySection)
      .map(([section, fields]) => ({
        section,
        fields: fields.filter((field) => field.value.trim()),
      }))
      .filter(({ fields }) => fields.length > 0);

    return (
      <section className="intake-end-screen page-shell">
        <div className={`intake-end-hero ${intakeComplete ? "is-complete" : "is-paused"}`}>
          <div className="intake-end-icon" aria-hidden="true">
            {intakeComplete ? <CheckCircle2 size={31} /> : <ClipboardCheck size={29} />}
          </div>
          <span className="product-kicker">
            {intakeComplete ? "Intake complete" : "Session ended"}
          </span>
          <h1>{intakeComplete ? "You’re all set." : "Your progress is saved."}</h1>
          <p>
            {intakeComplete
              ? "Your conversation has been organized into a clear intake for your care team to review."
              : "Everything collected so far is below. You can start a new intake whenever you’re ready."}
          </p>
          <div className="intake-end-metrics" aria-label="Intake status">
            <span><Check size={15} /> {patient?.completedFields || 0} details collected</span>
            <span><ShieldCheck size={15} /> {intakeComplete ? "Ready for clinician review" : "Saved privately"}</span>
            {patient?.id && <span className="intake-record-id">Record {patient.id}</span>}
          </div>
        </div>

        <div className="intake-end-grid">
          <article className="collected-form-card">
            <div className="intake-end-card-heading">
              <div>
                <span className="product-kicker"><ClipboardCheck size={13} /> Collected form</span>
                <h2>Your intake details</h2>
              </div>
              <span className="collected-count">{patient?.completedFields || 0}</span>
            </div>

            {capturedSections.length ? (
              <div className="collected-sections">
                {capturedSections.map(({ section, fields }) => (
                  <section className="collected-section" key={section}>
                    <h3>{section}</h3>
                    <div className="collected-field-grid">
                      {fields.map((field) => (
                        <div className="collected-field" key={field.key}>
                          <span>{field.label}</span>
                          <p>{field.value}</p>
                        </div>
                      ))}
                    </div>
                  </section>
                ))}
              </div>
            ) : (
              <div className="collected-empty-state">No intake details were collected in this session.</div>
            )}
          </article>

          <aside className="intake-end-summary">
            <div className="end-summary-status">
              <span><Sparkles size={17} /></span>
              <div>
                <small>{intakeComplete ? "Prepared summary" : "Session status"}</small>
                <strong>{intakeComplete ? "Ready for review" : "Intake not completed"}</strong>
              </div>
            </div>

            {intakeComplete ? (
              <>
                <div className="end-summary-copy">
                  <h2>What your care team will see</h2>
                  <p>{patient?.summary || "Your captured information is ready for clinician review."}</p>
                </div>
                <div className="end-routing-card">
                  <span>Suggested routing</span>
                  <strong>{patient?.suggestedSpecialty || "Clinical review"}</strong>
                  {patient?.routingReason && <p>{patient.routingReason}</p>}
                </div>
                <p className="end-review-note">
                  <ShieldCheck size={15} /> A clinician reviews the note and makes all care decisions.
                </p>
              </>
            ) : (
              <div className="end-summary-copy">
                <h2>This intake is unfinished</h2>
                <p>
                  The required details were not all confirmed, so this record has not been marked
                  ready for clinician review.
                </p>
              </div>
            )}

            <button className="end-restart-button" type="button" onClick={resetIntake}>
              <RefreshCw size={17} /> Start another intake
            </button>
          </aside>
        </div>
      </section>
    );
  }

  return (
    <section className="voice-session-shell page-shell">
      <audio ref={audioRef} autoPlay className="sr-only" />

      <header className="voice-session-header">
        <div className="session-identity">
          <span className="session-brand-dot"><AudioLines size={18} /></span>
          <div>
            <strong>{patient?.displayName === "New patient" ? "Voice intake" : patient?.displayName}</strong>
            <span>{patient?.id || "Preparing record"}</span>
          </div>
        </div>
        <div className="session-header-progress">
          <span>{patient?.completedFields || 0} details captured</span>
          <div><i style={{ width: `${progress}%` }} /></div>
        </div>
        <span className="session-privacy"><ShieldCheck size={14} /> Private</span>
      </header>

      {error && <div className="inline-alert session-alert"><AlertTriangle size={17} /><span>{error}</span></div>}

      <div className="voice-session-grid">
        <article className="conversation-stage">
          <div className="conversation-status">
            <span className={`session-state-dot state-${auraPhase}`} />
            <span>{active ? "Live conversation" : "Session saved"}</span>
          </div>

          <div className="aura-stage">
            <VoiceAura
              phase={auraPhase}
              muted={micMuted}
              inputAnalyser={inputAnalyserRef}
              outputAnalyser={outputAnalyserRef}
            />
            <div className="agent-state-copy" aria-live="polite">
              <strong>{micMuted ? "Microphone muted" : phaseCopy[auraPhase].label}</strong>
              <span>{micMuted ? "Unmute when you’re ready" : phaseCopy[auraPhase].detail}</span>
            </div>
          </div>

          <div className="live-transcript-panel" aria-label="Live conversation transcript">
            <div className="live-transcript-heading">
              <span>Live transcript</span>
              <small>Recent turns stay in view</small>
            </div>
            <div
              ref={transcriptFeedRef}
              className={`live-transcript-feed ${captionFinalized.agent ? "" : "agent-entering"}`}
              aria-live="polite"
              aria-atomic="false"
            >
              <div className={`live-transcript-turn turn-agent is-current ${captionFinalized.agent ? "is-hidden" : ""}`}>
                <span>N</span>
                <SmoothStreamingCaption
                  ref={agentCaptionRef}
                  active={!captionFinalized.agent}
                  charactersPerSecond={34}
                  placeholder={agentPlaceholder}
                  streaming={active && activeSpeaker === "agent"}
                />
              </div>
              <div className={`live-transcript-turn turn-patient is-current ${captionFinalized.patient ? "is-hidden" : ""}`}>
                <span>You</span>
                <SmoothStreamingCaption
                  ref={patientCaptionRef}
                  active={!captionFinalized.patient}
                  charactersPerSecond={32}
                  placeholder={patientPlaceholder}
                  streaming={active && activeSpeaker === "patient"}
                />
              </div>
              {turns.slice(-3).reverse().map((turn, index) => (
                <div
                  className={`live-transcript-turn turn-${turn.speaker} ${index === 0 ? "is-latest" : ""}`}
                  key={turn.id}
                >
                  <span>{turn.speaker === "patient" ? "You" : "N"}</span>
                  <p>{turn.text}</p>
                </div>
              ))}
            </div>
          </div>

          <div className="voice-control-dock" aria-label="Voice conversation controls">
            {active ? (
              <>
                <button
                  type="button"
                  className={`dock-button ${micMuted ? "is-muted" : ""}`}
                  onClick={toggleMicrophone}
                  aria-label={micMuted ? "Unmute microphone" : "Mute microphone"}
                  title={micMuted ? "Unmute microphone" : "Mute microphone"}
                >
                  {micMuted ? <MicOff size={19} /> : <Mic size={19} />}
                </button>
                <div className="dock-live-status">
                  <span className={`session-state-dot state-${auraPhase}`} />
                  {micMuted ? "Muted" : phaseCopy[auraPhase].label}
                </div>
                <button
                  type="button"
                  className="dock-end-button"
                  onClick={endConversation}
                  title="End conversation"
                >
                  <PhoneOff size={18} /> <span>End</span>
                </button>
              </>
            ) : (
              <button className="dock-restart-button" type="button" onClick={resetIntake}>
                <RefreshCw size={17} /> Start another intake
              </button>
            )}
          </div>
        </article>

        <aside className="intake-note-panel" aria-label="Live intake notes">
          <div className="note-panel-heading">
            <div>
              <span className="product-kicker"><Sparkles size={13} /> Live note</span>
              <h2>What I’ve heard</h2>
            </div>
            <span className="note-count">{patient?.completedFields || 0}</span>
          </div>
          <p className="note-panel-intro">
            Notes update quietly after each thought. Only relevant details are captured.
          </p>

          <div className="note-ledger">
            {Object.entries(fieldsBySection).map(([section, fields]) => {
              const captured = fields.filter((field) => field.value);
              return (
                <section className="note-section" key={section}>
                  <div className="note-section-heading">
                    <h3>{section}</h3>
                    <span>{captured.length}</span>
                  </div>
                  {captured.length ? (
                    <div className="captured-note-list">
                      {captured.map((field) => (
                        <div
                          className={`captured-note ${recentFields.has(field.key) ? "just-captured" : ""}`}
                          key={field.key}
                        >
                          <span><Check size={12} /> {field.label}</span>
                          <p>{field.value}</p>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <div className="empty-note-line"><span /> Listening for relevant details</div>
                  )}
                </section>
              );
            })}
          </div>

          {patient?.status === "ready" && (
            <div className="intake-ready-card">
              <span><CheckCircle2 size={19} /></span>
              <div>
                <small>Prepared for review</small>
                <strong>{patient.suggestedSpecialty}</strong>
                <p>{patient.routingReason}</p>
              </div>
            </div>
          )}

          <div className="note-panel-footer">
            <ClipboardCheck size={14} /> You’ll review the summary before it’s shared.
          </div>
        </aside>
      </div>
    </section>
  );
}
