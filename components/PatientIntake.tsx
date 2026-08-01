"use client";

import {
  AlertTriangle,
  Check,
  CheckCircle2,
  ClipboardList,
  Headphones,
  LoaderCircle,
  LockKeyhole,
  Mic,
  MicOff,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  Stethoscope,
  Volume2,
  WandSparkles,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  INTAKE_FIELD_DEFINITIONS,
  type IntakeChange,
  type IntakeFieldKey,
  type Patient,
} from "@/lib/intake";

type VoicePhase =
  | "idle"
  | "connecting"
  | "listening"
  | "thinking"
  | "speaking"
  | "ended"
  | "complete"
  | "error";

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

const phaseCopy: Record<VoicePhase, { label: string; detail: string }> = {
  idle: { label: "Ready when you are", detail: "Your intake has not started." },
  connecting: { label: "Preparing your conversation", detail: "Securing the microphone and care record…" },
  listening: { label: "I’m listening", detail: "Speak naturally—you can pause or correct anything." },
  thinking: { label: "Making sense of that", detail: "Organizing what you shared into your intake." },
  speaking: { label: "Nursai is speaking", detail: "You can interrupt whenever you need to." },
  ended: { label: "Conversation paused", detail: "Everything captured so far has been saved." },
  complete: { label: "Your intake is ready", detail: "Your care team can now review it." },
  error: { label: "We hit a connection issue", detail: "Your saved notes are still available." },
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
  if (!response.ok) {
    throw new Error(body.error || "The request could not be completed.");
  }
  return body;
}

export function PatientIntake() {
  const [phase, setPhase] = useState<VoicePhase>("idle");
  const [patient, setPatient] = useState<Patient | null>(null);
  const [patientCaption, setPatientCaption] = useState("");
  const [agentCaption, setAgentCaption] = useState("");
  const [error, setError] = useState("");
  const [recentFields, setRecentFields] = useState<Set<IntakeFieldKey>>(new Set());

  const peerRef = useRef<RTCPeerConnection | null>(null);
  const channelRef = useRef<RTCDataChannel | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const patientIdRef = useRef("");
  const endingRef = useRef(false);
  const completedRef = useRef(false);
  const processedCallsRef = useRef(new Set<string>());
  const savedTranscriptRef = useRef(new Set<string>());

  const sendEvent = useCallback((event: Record<string, unknown>) => {
    const channel = channelRef.current;
    if (channel?.readyState === "open") channel.send(JSON.stringify(event));
  }, []);

  const persistTranscript = useCallback((speaker: "patient" | "agent", text: string, id: string) => {
    const patientId = patientIdRef.current;
    const trimmed = text.trim();
    const transcriptId = `${speaker}:${id || trimmed}`;
    if (!patientId || !trimmed || savedTranscriptRef.current.has(transcriptId)) return;
    savedTranscriptRef.current.add(transcriptId);
    void fetch(`/api/patients/${encodeURIComponent(patientId)}/transcript`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ speaker, text: trimmed }),
    });
  }, []);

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
        const response = await fetch(`/api/patients/${encodeURIComponent(patientId)}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ changes }),
        });
        const result = await responseJson<{ patient: Patient }>(response);
        setPatient(result.patient);
        const keys = new Set(changes.map((change) => change.field));
        setRecentFields(keys);
        window.setTimeout(() => setRecentFields(new Set()), 2200);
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
        const result = await responseJson<{ patient: Patient }>(response);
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

    if (type === "response.done" && Array.isArray(event.response?.output)) {
      for (const item of event.response.output) {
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
      setPhase("listening");
      setPatientCaption("");
    } else if (type === "input_audio_buffer.speech_stopped") {
      setPhase("thinking");
    } else if (type === "conversation.item.input_audio_transcription.delta") {
      if (event.delta) setPatientCaption((current) => current + event.delta);
    } else if (type === "conversation.item.input_audio_transcription.completed") {
      const transcript = event.transcript || patientCaption;
      setPatientCaption(transcript);
      persistTranscript("patient", transcript, event.item_id || "");
    } else if (
      type === "response.output_audio_transcript.delta" ||
      type === "response.audio_transcript.delta"
    ) {
      setPhase("speaking");
      if (event.delta) setAgentCaption((current) => current + event.delta);
    } else if (
      type === "response.output_audio_transcript.done" ||
      type === "response.audio_transcript.done"
    ) {
      const transcript = event.transcript || agentCaption;
      setAgentCaption(transcript);
      persistTranscript("agent", transcript, event.item_id || event.response_id || "");
    } else if (type === "response.created") {
      setAgentCaption("");
      setPhase("thinking");
    } else if (type === "output_audio_buffer.started") {
      setPhase("speaking");
    } else if (type === "output_audio_buffer.stopped" || type === "response.done") {
      setPhase(completedRef.current ? "complete" : "listening");
    } else if (type === "response.function_call_arguments.done") {
      void handleToolCall(
        event.call_id || "",
        event.name || "",
        event.arguments || "{}",
      );
    } else if (type === "response.output_item.done" && event.item?.type === "function_call") {
      void handleToolCall(
        String(event.item.call_id || ""),
        String(event.item.name || ""),
        String(event.item.arguments || "{}"),
      );
    } else if (type === "error") {
      setError(event.error?.message || "The voice session reported an error.");
    }
  }, [agentCaption, handleToolCall, patientCaption, persistTranscript]);

  const closeConnections = useCallback(() => {
    endingRef.current = true;
    channelRef.current?.close();
    peerRef.current?.close();
    streamRef.current?.getTracks().forEach((track) => track.stop());
    if (audioRef.current) audioRef.current.srcObject = null;
    channelRef.current = null;
    peerRef.current = null;
    streamRef.current = null;
  }, []);

  useEffect(() => () => closeConnections(), [closeConnections]);

  const startIntake = useCallback(async () => {
    setError("");
    setPatientCaption("");
    setAgentCaption("");
    setPhase("connecting");
    endingRef.current = false;
    completedRef.current = false;
    processedCallsRef.current.clear();
    savedTranscriptRef.current.clear();

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
      });
      streamRef.current = stream;

      const patientResponse = await fetch("/api/patients", { method: "POST" });
      const patientResult = await responseJson<{ patient: Patient }>(patientResponse);
      setPatient(patientResult.patient);
      patientIdRef.current = patientResult.patient.id;

      const tokenResponse = await fetch("/api/realtime/token", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ patientId: patientResult.patient.id }),
      });
      const tokenResult = await responseJson<{ value: string }>(tokenResponse);
      if (!tokenResult.value) throw new Error("The voice session credential was missing.");

      const peer = new RTCPeerConnection();
      peerRef.current = peer;
      stream.getTracks().forEach((track) => peer.addTrack(track, stream));
      peer.ontrack = (trackEvent) => {
        if (audioRef.current) audioRef.current.srcObject = trackEvent.streams[0];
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
        const event = parseJson<RealtimeEvent>(String(message.data), {});
        handleRealtimeEvent(event);
      };
      channel.onopen = () => {
        setPhase("thinking");
        sendEvent({
          type: "conversation.item.create",
          item: {
            type: "message",
            role: "user",
            content: [{
              type: "input_text",
              text: "The patient is ready. Begin the voice intake now with your brief welcome and first question.",
            }],
          },
        });
        sendEvent({ type: "response.create" });
      };

      const offer = await peer.createOffer();
      await peer.setLocalDescription(offer);
      const sdpResponse = await fetch("https://api.openai.com/v1/realtime/calls", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${tokenResult.value}`,
          "Content-Type": "application/sdp",
        },
        body: offer.sdp,
      });
      if (!sdpResponse.ok) {
        const message = await sdpResponse.text();
        throw new Error(message || "OpenAI could not establish the voice call.");
      }
      await peer.setRemoteDescription({ type: "answer", sdp: await sdpResponse.text() });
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
  }, [closeConnections, handleRealtimeEvent, sendEvent]);

  const endConversation = useCallback(() => {
    closeConnections();
    setPhase(completedRef.current ? "complete" : "ended");
  }, [closeConnections]);

  const resetIntake = useCallback(() => {
    closeConnections();
    patientIdRef.current = "";
    setPatient(null);
    setPatientCaption("");
    setAgentCaption("");
    setError("");
    setPhase("idle");
  }, [closeConnections]);

  const fieldsBySection = useMemo(() => {
    const values = new Map(patient?.fields.map((field) => [field.fieldKey, field]));
    return INTAKE_FIELD_DEFINITIONS.reduce<Record<string, Array<{
      key: IntakeFieldKey;
      label: string;
      value: string;
      certainty?: string;
    }>>>((groups, definition) => {
      groups[definition.section] ??= [];
      const field = values.get(definition.key);
      groups[definition.section].push({
        key: definition.key,
        label: definition.label,
        value: field?.value || "",
        certainty: field?.certainty,
      });
      return groups;
    }, {});
  }, [patient]);

  const progress = patient
    ? Math.round((patient.completedFields / patient.totalFields) * 100)
    : 0;
  const active = ["connecting", "listening", "thinking", "speaking"].includes(phase);

  if (phase === "idle") {
    return (
      <section className="patient-welcome page-shell">
        <div className="welcome-copy">
          <span className="eyebrow"><WandSparkles size={15} /> Voice-first intake</span>
          <h1>Tell us what’s going on.<br /><em>We’ll take the notes.</em></h1>
          <p>
            Nursai will have a short conversation with you, ask helpful follow-up questions,
            and organize what you say for your care team.
          </p>
          <button className="primary-button start-button" type="button" onClick={startIntake}>
            <Mic size={20} /> Start my intake
          </button>
          <span className="mic-note"><LockKeyhole size={14} /> You’ll be asked for microphone access</span>
        </div>

        <div className="welcome-visual" aria-hidden="true">
          <div className="voice-orbit voice-orbit-large">
            <span className="orbit-dot orbit-dot-one" />
            <span className="orbit-dot orbit-dot-two" />
            <div className="voice-core"><Mic size={36} /></div>
          </div>
          <div className="floating-note floating-note-one"><Check size={15} /> Started 3 days ago</div>
          <div className="floating-note floating-note-two"><Check size={15} /> Worse with stairs</div>
          <div className="floating-note floating-note-three"><Sparkles size={15} /> Follow-up ready</div>
        </div>

        <div className="welcome-steps">
          <div><span>01</span><Headphones size={21} /><h3>Have a conversation</h3><p>Speak as you normally would. Pause or correct anything.</p></div>
          <div><span>02</span><ClipboardList size={21} /><h3>Watch notes appear</h3><p>Your answers become a structured intake as you talk.</p></div>
          <div><span>03</span><Stethoscope size={21} /><h3>Prepare your care team</h3><p>A clinician gets the summary, history, and full context.</p></div>
        </div>
        <p className="medical-note">
          <AlertTriangle size={15} /> If you may be having a medical emergency, call local emergency services now.
        </p>
      </section>
    );
  }

  return (
    <section className="intake-shell page-shell">
      <audio ref={audioRef} autoPlay className="sr-only" />
      <div className="intake-topline">
        <div>
          <span className="eyebrow">Intake {patient?.id || "starting"}</span>
          <h1>{patient?.displayName === "New patient" ? "Your voice intake" : `${patient?.displayName}’s intake`}</h1>
        </div>
        <div className="intake-top-actions">
          {active && (
            <button className="secondary-button danger-hover" type="button" onClick={endConversation}>
              <MicOff size={17} /> End conversation
            </button>
          )}
          {!active && (
            <button className="secondary-button" type="button" onClick={resetIntake}>
              <RefreshCw size={16} /> Start another
            </button>
          )}
        </div>
      </div>

      {error && <div className="inline-alert"><AlertTriangle size={17} /><span>{error}</span></div>}

      <div className="intake-grid">
        <div className="voice-panel">
          <div className={`voice-stage phase-${phase}`}>
            <div className="voice-status-badge">
              <span className="live-dot" /> Live voice
            </div>
            <div className="voice-orbit active-orbit" aria-hidden="true">
              <span className="voice-ring voice-ring-one" />
              <span className="voice-ring voice-ring-two" />
              <div className="voice-core">
                {phase === "connecting" || phase === "thinking" ? (
                  <LoaderCircle size={34} className="spin" />
                ) : phase === "speaking" ? <Volume2 size={34} /> : phase === "complete" ? (
                  <CheckCircle2 size={36} />
                ) : <Mic size={34} />}
              </div>
            </div>
            <h2>{phaseCopy[phase].label}</h2>
            <p>{phaseCopy[phase].detail}</p>
            <div className="waveform" aria-hidden="true">
              {Array.from({ length: 24 }, (_, index) => <span key={index} />)}
            </div>
          </div>

          <div className="caption-card" aria-live="polite">
            <div className="caption-row patient-caption">
              <span>You</span>
              <p>{patientCaption || (phase === "listening" ? "Go ahead—I’m listening…" : "Your words will appear here.")}</p>
            </div>
            <div className="caption-divider" />
            <div className="caption-row agent-caption">
              <span>Nursai</span>
              <p>{agentCaption || (phase === "connecting" ? "Joining the conversation…" : "Preparing the next question…")}</p>
            </div>
          </div>

          {patient?.status === "ready" && (
            <div className="completion-card">
              <span className="completion-icon"><CheckCircle2 size={22} /></span>
              <div>
                <span className="eyebrow">Prepared for review</span>
                <h3>{patient.suggestedSpecialty}</h3>
                <p>{patient.summary}</p>
                <small>{patient.routingReason}</small>
              </div>
            </div>
          )}

          <div className="privacy-strip"><ShieldCheck size={16} /> Your microphone turns off when you end the conversation.</div>
        </div>

        <aside className="live-form" aria-label="Live intake notes">
          <div className="form-heading">
            <div>
              <span className="eyebrow"><Sparkles size={14} /> Updating as you speak</span>
              <h2>Your intake notes</h2>
            </div>
            <span className="progress-number">{progress}%</span>
          </div>
          <div className="progress-track"><span style={{ width: `${progress}%` }} /></div>
          <p className="form-helper">You don’t need every field. Nursai focuses on what’s relevant to your concern.</p>

          <div className="form-sections">
            {Object.entries(fieldsBySection).map(([section, fields]) => (
              <div className="form-section" key={section}>
                <h3>{section}</h3>
                <div className="field-list">
                  {fields.map((field) => (
                    <div className={`intake-field ${field.value ? "has-value" : ""} ${recentFields.has(field.key) ? "just-updated" : ""}`} key={field.key}>
                      <div className="field-label">
                        <span>{field.label}</span>
                        {field.value && <Check size={14} />}
                      </div>
                      <p>{field.value || "Listening for this…"}</p>
                    </div>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </aside>
      </div>
    </section>
  );
}
