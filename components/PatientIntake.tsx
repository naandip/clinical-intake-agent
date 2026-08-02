"use client";

import {
  AlertTriangle,
  ArrowRight,
  AudioLines,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Circle,
  ClipboardCheck,
  Edit3,
  Keyboard,
  LockKeyhole,
  LoaderCircle,
  Mic,
  MicOff,
  Pause,
  Play,
  ShieldCheck,
  Sparkles,
  Square,
  Volume2,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import {
  getMissingRequiredIntakeFields,
  INTAKE_FIELD_DEFINITIONS,
  INTAKE_FIELD_MAP,
  REQUIRED_INTAKE_FIELD_KEYS,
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
type SessionMode = "voice" | "text";

type SessionTurn = {
  id: string;
  entryId: string;
  speaker: Speaker;
  text: string;
};

type RealtimeEvent = {
  type?: string;
  delta?: string;
  text?: string;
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

const OPENING_FALLBACK_MS = 1_200;
const OPENING_AUDIO_FALLBACK_MS = 1_800;
const COMPLETION_AUDIO_FALLBACK_MS = 1_800;
const SUBMITTED_NOTICE_MS = 4_500;
const COMPLETION_RESPONSE_INSTRUCTIONS =
  'Say exactly one short closing sentence: "Your intake is ready for review. When everything looks right, select Submit intake." Do not ask a question or add anything else.';

const phaseCopy: Record<AuraPhase, { label: string; detail: string }> = {
  connecting: { label: "Getting things ready", detail: "This should only take a moment" },
  listening: { label: "Your turn", detail: "Go ahead when you’re ready" },
  thinking: { label: "Updating your intake", detail: "" },
  speaking: { label: "Ditto is speaking", detail: "You can interrupt at any time" },
  ended: { label: "Conversation paused", detail: "Your answers so far are saved" },
  complete: { label: "All done", detail: "Your intake is ready to review" },
  error: { label: "Connection paused", detail: "Your answers so far are saved" },
};

const ESSENTIAL_FIELD_KEYS = new Set<IntakeFieldKey>(REQUIRED_INTAKE_FIELD_KEYS);

const PATIENT_SECTION_LABELS: Record<string, string> = {
  Identity: "About you",
  "Current concern": "Today’s visit",
  "Health history": "Health background",
};

const PATIENT_TYPED_VISIT_FIELD_KEYS = new Set<IntakeFieldKey>([
  "reason_for_visit",
  "symptom_onset",
  "severity",
  "associated_symptoms",
]);

type DisplayField = {
  key: IntakeFieldKey;
  label: string;
  value: string;
  required: boolean;
  certainty?: IntakeChange["certainty"];
};

function IntakeChecklist({
  groups,
  recentFields,
  preview = false,
  onEdit,
  selectedFieldKey,
}: {
  groups: Record<string, DisplayField[]>;
  recentFields: Set<IntakeFieldKey>;
  preview?: boolean;
  onEdit?: (field: DisplayField) => void;
  selectedFieldKey?: IntakeFieldKey | null;
}) {
  return (
    <div className={`intake-checklist ${preview ? "is-preview" : "is-editable"}`}>
      {Object.entries(groups).map(([section, fields]) => {
        const visibleFields = preview && section === "Current concern" ? fields.slice(0, 4) : fields;

        return (
          <section
            className={`intake-checklist-section ${section === "Current concern" ? "is-todays-visit" : ""}`}
            key={section}
          >
            <div className="intake-checklist-section-heading">
              <h3>{PATIENT_SECTION_LABELS[section] || section}</h3>
            </div>
            <div className="intake-field-grid">
              {visibleFields.map((field) => {
                const captured = Boolean(field.value.trim());
                const needsCheck = captured && field.certainty === "uncertain";
                const content = (
                  <>
                    {!preview && (
                      <span className="intake-field-icon" aria-hidden="true">
                        {captured ? <CheckCircle2 size={17} /> : <Circle size={17} />}
                      </span>
                    )}
                    <span className="intake-field-copy">
                      <strong>
                        {field.label}
                        {field.required && (
                          <>
                            <span className="intake-required-star" aria-hidden="true">*</span>
                            <span className="sr-only"> required</span>
                          </>
                        )}
                      </strong>
                      {captured && <small className="has-value">{field.value}</small>}
                    </span>
                    {onEdit && <Edit3 className="intake-field-edit" size={13} aria-hidden="true" />}
                    {needsCheck && <span className="intake-field-check">Check</span>}
                  </>
                );

                return onEdit ? (
                  <button
                    type="button"
                    className={`intake-field-row ${captured ? "is-captured" : "is-empty"} ${field.required ? "is-essential" : ""} ${recentFields.has(field.key) ? "just-captured" : ""} ${selectedFieldKey === field.key ? "is-editing" : ""}`}
                    key={field.key}
                    onClick={() => onEdit(field)}
                    aria-label={captured ? `Edit ${field.label}: ${field.value}` : `Fill in ${field.label}`}
                    aria-controls="intake-field-editor"
                  >
                    {content}
                  </button>
                ) : (
                  <div
                    className={`intake-field-row ${captured ? "is-captured" : "is-empty"} ${field.required ? "is-essential" : ""}`}
                    key={field.key}
                  >
                    {content}
                  </div>
                );
              })}
            </div>
          </section>
        );
      })}
    </div>
  );
}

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

function buildPatientReview(patient: Patient) {
  const fields = new Map(patient.fields.map((field) => [field.fieldKey, field.value.trim()]));
  const summary = [
    fields.get("reason_for_visit") && `Reason for visit: ${fields.get("reason_for_visit")}`,
    fields.get("symptom_onset") && `Onset: ${fields.get("symptom_onset")}`,
    fields.get("severity") && `Severity: ${fields.get("severity")}`,
    fields.get("associated_symptoms") && `Other symptoms: ${fields.get("associated_symptoms")}`,
    fields.get("medications") && `Medications: ${fields.get("medications")}`,
    fields.get("allergies") && `Allergies: ${fields.get("allergies")}`,
  ].filter(Boolean).join(". ");

  return {
    summary: summary || "Patient-completed intake is ready for clinician review.",
    suggestedSpecialty: "Primary care",
    routingReason: "Required intake details are complete and ready for clinician review.",
    urgency: patient.urgency,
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
  const [sessionMode, setSessionMode] = useState<SessionMode>("voice");
  const [showTranscriptHistory, setShowTranscriptHistory] = useState(false);
  const [recentFields, setRecentFields] = useState<Set<IntakeFieldKey>>(new Set());
  const [switchingToVoice, setSwitchingToVoice] = useState(false);
  const [editingFieldKey, setEditingFieldKey] = useState<IntakeFieldKey | null>(null);
  const [fieldDraft, setFieldDraft] = useState("");
  const [fieldSaving, setFieldSaving] = useState(false);
  const [editingTranscriptId, setEditingTranscriptId] = useState<string | null>(null);
  const [transcriptDraft, setTranscriptDraft] = useState("");
  const [transcriptSaving, setTranscriptSaving] = useState(false);
  const [finishingIntake, setFinishingIntake] = useState(false);
  const [sessionPaused, setSessionPaused] = useState(false);
  const [showSubmittedNotice, setShowSubmittedNotice] = useState(false);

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
  const processedCallsRef = useRef(new Set<string>());
  const savedTranscriptRef = useRef(new Set<string>());
  const transcriptEntryIdsRef = useRef(new Map<string, string>());
  const transcriptSavePromisesRef = useRef(new Map<string, Promise<void>>());
  const eventHandlerRef = useRef<(event: RealtimeEvent) => void>(() => undefined);
  const startConversationRef = useRef<() => void>(() => undefined);
  const patientCaptionRef = useRef<SmoothStreamingCaptionHandle | null>(null);
  const agentCaptionRef = useRef<SmoothStreamingCaptionHandle | null>(null);
  const fieldInputRef = useRef<HTMLTextAreaElement | null>(null);
  const genderSelectRef = useRef<HTMLSelectElement | null>(null);
  const intakePanelRef = useRef<HTMLElement | null>(null);
  const pendingAgentTranscriptRef = useRef<{ id: string; text: string } | null>(null);
  const agentAudioStateRef = useRef<"waiting" | "playing" | "stopped">("waiting");
  const agentTranscriptFinalRef = useRef(false);
  const agentTranscriptFallbackTimerRef = useRef<number | null>(null);
  const queuedFormMessagesRef = useRef<string[]>([]);
  const sessionPausedRef = useRef(false);
  const responseNeededAfterPauseRef = useRef(false);
  const micMutedBeforePauseRef = useRef(false);
  const activeProviderRef = useRef<VoiceProvider>("openai");
  const openingFallbackTimerRef = useRef<number | null>(null);
  const completionAudioFallbackTimerRef = useRef<number | null>(null);
  const submittedNoticeTimerRef = useRef<number | null>(null);
  const openingReleaseFallbackTimerRef = useRef<number | null>(null);
  const openingTurnRef = useRef(false);
  const micMutedRef = useRef(false);
  const responseInProgressRef = useRef(false);

  const sendEvent = useCallback((event: Record<string, unknown>) => {
    const channel = channelRef.current;
    if (channel?.readyState === "open") channel.send(JSON.stringify(event));
  }, []);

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

  const releaseOpeningMicrophone = useCallback(() => {
    if (!openingTurnRef.current) return;
    openingTurnRef.current = false;
    if (openingReleaseFallbackTimerRef.current !== null) {
      window.clearTimeout(openingReleaseFallbackTimerRef.current);
      openingReleaseFallbackTimerRef.current = null;
    }
    if (!sessionPausedRef.current && !micMutedRef.current) {
      streamRef.current?.getAudioTracks().forEach((track) => {
        track.enabled = true;
      });
    }
  }, []);

  const addTurn = useCallback((speaker: Speaker, text: string, id: string, entryId: string) => {
    const trimmed = text.trim();
    if (!trimmed) return;
    const turnId = id || `${speaker}-${trimmed}`;
    setTurns((current) => {
      const existingIndex = current.findIndex((turn) => turn.id === turnId);
      if (existingIndex >= 0) {
        const next = [...current];
        next[existingIndex] = { id: turnId, entryId, speaker, text: trimmed };
        return next;
      }
      return [...current, { id: turnId, entryId, speaker, text: trimmed }].slice(-8);
    });
  }, []);

  const recordTranscript = useCallback((speaker: Speaker, text: string, id: string) => {
    const patientId = patientIdRef.current;
    const trimmed = text.trim();
    if (!trimmed) return;
    const turnId = id || `${speaker}-${trimmed}`;
    const transcriptId = `${speaker}:${turnId}`;
    const entryId = transcriptEntryIdsRef.current.get(transcriptId) || crypto.randomUUID();
    transcriptEntryIdsRef.current.set(transcriptId, entryId);
    addTurn(speaker, trimmed, turnId, entryId);
    if (!patientId || savedTranscriptRef.current.has(transcriptId)) return;
    savedTranscriptRef.current.add(transcriptId);
    const savePromise = fetch(`/api/patients/${encodeURIComponent(patientId)}/transcript`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ entryId, speaker, text: trimmed }),
    }).then(async (response) => {
      if (!response.ok) {
        const result = (await response.json()) as { error?: string };
        throw new Error(result.error || "The transcript could not be saved.");
      }
    });
    transcriptSavePromisesRef.current.set(entryId, savePromise);
    void savePromise
      .catch(() => undefined)
      .finally(() => {
        if (transcriptSavePromisesRef.current.get(entryId) === savePromise) {
          transcriptSavePromisesRef.current.delete(entryId);
        }
      });
  }, [addTurn]);

  const replyToTool = useCallback((
    callId: string,
    output: Record<string, unknown>,
    responseInstructions?: string,
  ) => {
    sendEvent({
      type: "conversation.item.create",
      item: {
        type: "function_call_output",
        call_id: callId,
        output: JSON.stringify(output),
      },
    });
    sendEvent(responseInstructions
      ? { type: "response.create", response: { instructions: responseInstructions } }
      : { type: "response.create" });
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
        replyToTool(
          callId,
          { ok: true, intake_status: "ready_for_clinician" },
          COMPLETION_RESPONSE_INSTRUCTIONS,
        );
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

    if (type === "response.done") responseInProgressRef.current = false;

    if (
      (type === "session.created" && activeProviderRef.current === "openai")
      || (type === "session.updated" && activeProviderRef.current === "inworld")
    ) {
      startConversationRef.current();
    }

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

    if (sessionPausedRef.current && (
      type.startsWith("response.output_text.")
      || type.startsWith("response.output_audio.")
      || type.startsWith("response.output_audio_transcript.")
      || type.startsWith("response.audio_transcript.")
      || type.startsWith("output_audio_buffer.")
    )) {
      if (type === "output_audio_buffer.started") {
        sendEvent({ type: "response.cancel" });
        sendEvent({ type: "output_audio_buffer.clear" });
      }
      return;
    }

    if (type === "input_audio_buffer.speech_started") {
      setActiveSpeaker("patient");
      setPhase("listening");
      setCaptionFinalized({ patient: false, agent: true });
      patientCaptionRef.current?.clear();
      agentCaptionRef.current?.clear();
    } else if (type === "input_audio_buffer.speech_stopped") {
      setPhase("thinking");
    } else if (type === "conversation.item.input_audio_transcription.delta") {
      setActiveSpeaker("patient");
      if (event.delta) patientCaptionRef.current?.append(event.delta);
    } else if (type === "conversation.item.input_audio_transcription.completed") {
      const transcript = event.transcript || patientCaptionRef.current?.current() || "";
      patientCaptionRef.current?.replace(transcript);
      recordTranscript("patient", transcript, event.item_id || "");
      setCaptionFinalized((current) => ({ ...current, patient: true }));
    } else if (type === "response.output_text.delta") {
      setActiveSpeaker("agent");
      setCaptionFinalized((current) => ({ ...current, agent: false }));
      if (event.delta) agentCaptionRef.current?.append(event.delta);
    } else if (type === "response.output_text.done") {
      const text = event.text || agentCaptionRef.current?.current() || "";
      agentCaptionRef.current?.replace(text);
      recordTranscript("agent", text, event.item_id || event.response_id || "");
      setCaptionFinalized((current) => ({ ...current, agent: true }));
      if (sessionMode === "text") {
        setPhase(completedRef.current ? "complete" : "listening");
      }
    } else if (
      type === "response.output_audio_transcript.delta" ||
      type === "response.audio_transcript.delta"
    ) {
      if (event.delta) {
        agentTranscriptFinalRef.current = false;
        const pending = pendingAgentTranscriptRef.current;
        pendingAgentTranscriptRef.current = {
          id: event.item_id || event.response_id || pending?.id || "",
          text: `${pending?.text || ""}${event.delta}`,
        };
        if (agentAudioStateRef.current === "playing") {
          agentCaptionRef.current?.append(event.delta);
        }
      }
    } else if (
      type === "response.output_audio_transcript.done" ||
      type === "response.audio_transcript.done"
    ) {
      const transcript = event.transcript || pendingAgentTranscriptRef.current?.text || "";
      agentTranscriptFinalRef.current = true;
      if (agentTranscriptFallbackTimerRef.current !== null) {
        window.clearTimeout(agentTranscriptFallbackTimerRef.current);
        agentTranscriptFallbackTimerRef.current = null;
      }
      pendingAgentTranscriptRef.current = {
        id: event.item_id || event.response_id || pendingAgentTranscriptRef.current?.id || "",
        text: transcript,
      };
      if (agentAudioStateRef.current === "playing" && !agentCaptionRef.current?.current()) {
        agentCaptionRef.current?.replace(transcript);
      } else if (agentAudioStateRef.current === "stopped") {
        recordTranscript("agent", transcript, pendingAgentTranscriptRef.current.id);
        pendingAgentTranscriptRef.current = null;
      }
    } else if (type === "response.created") {
      responseInProgressRef.current = true;
      setActiveSpeaker("agent");
      agentCaptionRef.current?.clear();
      pendingAgentTranscriptRef.current = null;
      agentAudioStateRef.current = "waiting";
      agentTranscriptFinalRef.current = false;
      if (agentTranscriptFallbackTimerRef.current !== null) {
        window.clearTimeout(agentTranscriptFallbackTimerRef.current);
        agentTranscriptFallbackTimerRef.current = null;
      }
      setCaptionFinalized((current) => ({ ...current, agent: true }));
      setPhase("thinking");
    } else if (type === "output_audio_buffer.started") {
      if (openingReleaseFallbackTimerRef.current !== null) {
        window.clearTimeout(openingReleaseFallbackTimerRef.current);
        openingReleaseFallbackTimerRef.current = null;
      }
      if (completionAudioFallbackTimerRef.current !== null) {
        window.clearTimeout(completionAudioFallbackTimerRef.current);
        completionAudioFallbackTimerRef.current = null;
      }
      agentAudioStateRef.current = "playing";
      setActiveSpeaker("agent");
      agentCaptionRef.current?.clear();
      if (pendingAgentTranscriptRef.current?.text) {
        agentCaptionRef.current?.replace(pendingAgentTranscriptRef.current.text);
      }
      setCaptionFinalized((current) => ({ ...current, agent: false }));
      setPhase("speaking");
    } else if (type === "output_audio_buffer.stopped" || type === "output_audio_buffer.cleared") {
      releaseOpeningMicrophone();
      if (completionAudioFallbackTimerRef.current !== null) {
        window.clearTimeout(completionAudioFallbackTimerRef.current);
        completionAudioFallbackTimerRef.current = null;
      }
      agentAudioStateRef.current = "stopped";
      const pendingTranscript = pendingAgentTranscriptRef.current;
      if (pendingTranscript?.text.trim() && agentTranscriptFinalRef.current) {
        recordTranscript("agent", pendingTranscript.text, pendingTranscript.id);
        pendingAgentTranscriptRef.current = null;
      } else if (pendingTranscript?.text.trim()) {
        agentTranscriptFallbackTimerRef.current = window.setTimeout(() => {
          const fallbackTranscript = pendingAgentTranscriptRef.current;
          if (fallbackTranscript?.text.trim()) {
            recordTranscript("agent", fallbackTranscript.text, fallbackTranscript.id);
            pendingAgentTranscriptRef.current = null;
          }
          agentTranscriptFallbackTimerRef.current = null;
        }, 500);
      }
      setCaptionFinalized((current) => ({ ...current, agent: true }));
      if (type === "output_audio_buffer.stopped") {
        setPhase(completedRef.current ? "complete" : "listening");
      } else {
        setPhase(completedRef.current ? "thinking" : "listening");
      }
    } else if (type === "response.done" && !responseHasTool) {
      if (openingTurnRef.current && agentAudioStateRef.current === "waiting") {
        openingReleaseFallbackTimerRef.current = window.setTimeout(
          releaseOpeningMicrophone,
          OPENING_AUDIO_FALLBACK_MS,
        );
      }
      if (completedRef.current && sessionMode === "text") {
        setPhase("complete");
      } else if (completedRef.current && agentAudioStateRef.current === "stopped") {
        setPhase("complete");
      } else if (completedRef.current && agentAudioStateRef.current === "waiting") {
        completionAudioFallbackTimerRef.current = window.setTimeout(() => {
          if (completedRef.current && agentAudioStateRef.current === "waiting") {
            setPhase("complete");
          }
          completionAudioFallbackTimerRef.current = null;
        }, COMPLETION_AUDIO_FALLBACK_MS);
      } else if (sessionMode === "text") {
        setPhase("listening");
      }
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
    handleToolCall,
    recordTranscript,
    releaseOpeningMicrophone,
    sendEvent,
    sessionMode,
  ]);

  useEffect(() => {
    eventHandlerRef.current = handleRealtimeEvent;
  }, [handleRealtimeEvent]);

  const closeConnections = useCallback(() => {
    endingRef.current = true;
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
    if (agentTranscriptFallbackTimerRef.current !== null) {
      window.clearTimeout(agentTranscriptFallbackTimerRef.current);
      agentTranscriptFallbackTimerRef.current = null;
    }
    if (openingFallbackTimerRef.current !== null) {
      window.clearTimeout(openingFallbackTimerRef.current);
      openingFallbackTimerRef.current = null;
    }
    if (completionAudioFallbackTimerRef.current !== null) {
      window.clearTimeout(completionAudioFallbackTimerRef.current);
      completionAudioFallbackTimerRef.current = null;
    }
    if (openingReleaseFallbackTimerRef.current !== null) {
      window.clearTimeout(openingReleaseFallbackTimerRef.current);
      openingReleaseFallbackTimerRef.current = null;
    }
    openingTurnRef.current = false;
    responseInProgressRef.current = false;
    startConversationRef.current = () => undefined;
  }, []);

  useEffect(() => () => {
    closeConnections();
    if (submittedNoticeTimerRef.current !== null) {
      window.clearTimeout(submittedNoticeTimerRef.current);
    }
  }, [closeConnections]);

  useEffect(() => {
    if (phase === "complete") closeConnections();
  }, [closeConnections, phase]);

  const startIntake = useCallback(async (
    mode: SessionMode = "voice",
    resumePatient?: Patient,
  ) => {
    closeConnections();
    setError("");
    setShowSubmittedNotice(false);
    if (submittedNoticeTimerRef.current !== null) {
      window.clearTimeout(submittedNoticeTimerRef.current);
      submittedNoticeTimerRef.current = null;
    }
    if (!resumePatient) setTurns([]);
    setShowTranscriptHistory(false);
    setSessionMode(mode);
    setSessionPaused(false);
    sessionPausedRef.current = false;
    responseNeededAfterPauseRef.current = false;
    micMutedBeforePauseRef.current = false;
    setEditingFieldKey(null);
    setFieldDraft("");
    setEditingTranscriptId(null);
    setTranscriptDraft("");
    setTranscriptSaving(false);
    setFinishingIntake(false);
    setCaptionFinalized({ patient: true, agent: true });
    setMicMuted(mode === "text");
    micMutedRef.current = mode === "text";
    setActiveSpeaker("agent");
    patientCaptionRef.current?.clear();
    agentCaptionRef.current?.clear();
    setPhase("connecting");
    endingRef.current = false;
    completedRef.current = false;
    processedCallsRef.current.clear();
    savedTranscriptRef.current.clear();
    transcriptEntryIdsRef.current.clear();
    transcriptSavePromisesRef.current.clear();
    pendingAgentTranscriptRef.current = null;
    agentAudioStateRef.current = "waiting";
    agentTranscriptFinalRef.current = false;
    openingTurnRef.current = mode === "voice";
    responseInProgressRef.current = false;
    if (agentTranscriptFallbackTimerRef.current !== null) {
      window.clearTimeout(agentTranscriptFallbackTimerRef.current);
      agentTranscriptFallbackTimerRef.current = null;
    }

    try {
      let stream: MediaStream | null = null;
      if (mode === "voice") {
        stream = await navigator.mediaDevices.getUserMedia({
          audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
        });
        stream.getAudioTracks().forEach((track) => {
          track.enabled = false;
        });
        streamRef.current = stream;
        await attachAnalyser(stream, inputAnalyserRef);
      }

      let sessionPatient = resumePatient;
      if (!sessionPatient) {
        const patientResponse = await fetch("/api/patients", { method: "POST" });
        const patientResult = await responseJson<{ patient: Patient }>(patientResponse);
        sessionPatient = patientResult.patient;
      }
      setPatient(sessionPatient);
      patientIdRef.current = sessionPatient.id;

      let sessionResult: RealtimeSessionBootstrap;
      let selectedProvider: VoiceProvider = "openai";
      if (mode === "voice") {
        const settingsResponse = await fetch("/api/settings/voice-provider", {
          cache: "no-store",
        });
        const settings = await responseJson<{ provider: VoiceProvider }>(settingsResponse);
        selectedProvider = settings.provider;
      }
      activeProviderRef.current = selectedProvider;

      if (selectedProvider === "inworld") {
        const tokenResponse = await fetch("/api/inworld/session", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ patientId: sessionPatient.id }),
        });
        const inworldSession = await responseJson<Omit<RealtimeSessionBootstrap, "provider">>(
          tokenResponse,
        );
        if (!inworldSession.token || !inworldSession.callsUrl || !inworldSession.session) {
          throw new Error("The Inworld voice session configuration was incomplete.");
        }
        sessionResult = { provider: "inworld", ...inworldSession };
      } else {
        const tokenResponse = await fetch("/api/realtime/token", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ patientId: sessionPatient.id, mode }),
        });
        const tokenResult = await responseJson<{ value: string }>(tokenResponse);
        if (!tokenResult.value) throw new Error("The voice session credential was missing.");
        sessionResult = {
          provider: "openai",
          token: tokenResult.value,
          callsUrl: "https://api.openai.com/v1/realtime/calls",
          iceServers: [],
        };
      }

      const peer = new RTCPeerConnection({ iceServers: sessionResult.iceServers || [] });
      peerRef.current = peer;
      if (stream) {
        stream.getTracks().forEach((track) => peer.addTrack(track, stream));
      } else {
        // Reserve an outgoing audio sender so typing-mode patients can turn on
        // the microphone later without starting a new intake session.
        peer.addTransceiver("audio", { direction: "sendrecv" });
      }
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
      let conversationStarted = false;
      const beginConversation = () => {
        if (conversationStarted) return;
        conversationStarted = true;
        if (openingFallbackTimerRef.current !== null) {
          window.clearTimeout(openingFallbackTimerRef.current);
          openingFallbackTimerRef.current = null;
        }
        setPhase("thinking");
        const capturedContext = resumePatient?.fields
          .filter((field) => field.value.trim())
          .map((field) => `${field.label}: ${field.value}`)
          .join("; ");
        const missingRequired = resumePatient
          ? REQUIRED_INTAKE_FIELD_KEYS.filter((key) => !resumePatient.fields.some(
            (field) => field.fieldKey === key && field.value.trim(),
          ))
          : [];
        const openingMessage = resumePatient
          ? `The patient is resuming this intake and will answer by ${mode === "text" ? "editing the form" : "voice or editing the form"}. Already captured: ${capturedContext || "nothing yet"}. Do not ask for captured details again. ${missingRequired.length ? "Give one brief welcome-back sentence, then ask the next missing required question exactly once. Stop speaking immediately after that one question." : "Give one brief welcome-back sentence, then ask exactly once what they want to correct or add. Stop speaking after the question."}`
          : `Start the intake now. Say only: "Hi, I'm Ditto. What's your full name?"`;
        sendEvent({
          type: "conversation.item.create",
          item: {
            type: "message",
            role: "user",
            content: [{
              type: "input_text",
              text: openingMessage,
            }],
          },
        });
        for (const queuedMessage of queuedFormMessagesRef.current) {
          sendEvent({
            type: "conversation.item.create",
            item: {
              type: "message",
              role: "user",
              content: [{ type: "input_text", text: queuedMessage }],
            },
          });
        }
        queuedFormMessagesRef.current = [];
        sendEvent({ type: "response.create" });
      };
      startConversationRef.current = beginConversation;
      channel.onopen = () => {
        if (sessionResult.provider === "inworld" && sessionResult.session) {
          setPhase("thinking");
          sendEvent({
            type: "session.update",
            session: sessionResult.session,
          });
        }
        openingFallbackTimerRef.current = window.setTimeout(
          beginConversation,
          sessionResult.provider === "inworld" ? OPENING_FALLBACK_MS * 2 : OPENING_FALLBACK_MS,
        );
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
        mode === "voice" && startError instanceof DOMException && startError.name === "NotAllowedError"
          ? "Microphone access is needed for a voice intake. Allow access and try again."
          : startError instanceof Error
            ? startError.message
            : "The voice intake could not start.",
      );
      setPhase("error");
    }
  }, [attachAnalyser, closeConnections, sendEvent]);

  const finishForReview = useCallback(async () => {
    const currentPatient = patient;
    if (!currentPatient || finishingIntake) return;
    const missingFields = getMissingRequiredIntakeFields(currentPatient.fields);
    if (missingFields.length > 0) {
      setError("Complete the required fields before reviewing your intake.");
      return;
    }

    if (currentPatient.status === "ready") {
      completedRef.current = true;
      closeConnections();
      setPhase("complete");
      return;
    }

    setFinishingIntake(true);
    setError("");
    if (responseInProgressRef.current) {
      sendEvent({ type: "response.cancel" });
      sendEvent({ type: "output_audio_buffer.clear" });
    }
    try {
      const review = buildPatientReview(currentPatient);
      const response = await fetch(`/api/patients/${encodeURIComponent(currentPatient.id)}/complete`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(review),
      });
      const result = await responseJson<{ patient: Patient }>(response);
      completedRef.current = true;
      setPatient(result.patient);
      closeConnections();
      setPhase("complete");
    } catch (completionError) {
      setError(
        completionError instanceof Error
          ? completionError.message
          : "Your intake could not be prepared for review.",
      );
    } finally {
      setFinishingIntake(false);
    }
  }, [closeConnections, finishingIntake, patient, sendEvent]);

  const endConversation = useCallback(async () => {
    if (patient && getMissingRequiredIntakeFields(patient.fields).length === 0) {
      await finishForReview();
      return;
    }
    setSessionPaused(false);
    sessionPausedRef.current = false;
    responseNeededAfterPauseRef.current = false;
    micMutedBeforePauseRef.current = false;
    closeConnections();
    setPhase("ended");
  }, [closeConnections, finishForReview, patient]);

  const resetIntake = useCallback(() => {
    closeConnections();
    patientIdRef.current = "";
    setPatient(null);
    setTurns([]);
    setCaptionFinalized({ patient: true, agent: true });
    setError("");
    setMicMuted(false);
    micMutedRef.current = false;
    setSessionMode("voice");
    setShowTranscriptHistory(false);
    setSwitchingToVoice(false);
    setEditingFieldKey(null);
    setFieldDraft("");
    setFieldSaving(false);
    setEditingTranscriptId(null);
    setTranscriptDraft("");
    setTranscriptSaving(false);
    setFinishingIntake(false);
    setSessionPaused(false);
    sessionPausedRef.current = false;
    responseNeededAfterPauseRef.current = false;
    micMutedBeforePauseRef.current = false;
    pendingAgentTranscriptRef.current = null;
    agentAudioStateRef.current = "waiting";
    agentTranscriptFinalRef.current = false;
    if (agentTranscriptFallbackTimerRef.current !== null) {
      window.clearTimeout(agentTranscriptFallbackTimerRef.current);
      agentTranscriptFallbackTimerRef.current = null;
    }
    transcriptEntryIdsRef.current.clear();
    transcriptSavePromisesRef.current.clear();
    queuedFormMessagesRef.current = [];
    patientCaptionRef.current?.clear();
    agentCaptionRef.current?.clear();
    setPhase("idle");
  }, [closeConnections]);

  const submitIntake = useCallback(() => {
    resetIntake();
    setShowSubmittedNotice(true);
    if (submittedNoticeTimerRef.current !== null) {
      window.clearTimeout(submittedNoticeTimerRef.current);
    }
    submittedNoticeTimerRef.current = window.setTimeout(() => {
      setShowSubmittedNotice(false);
      submittedNoticeTimerRef.current = null;
    }, SUBMITTED_NOTICE_MS);
  }, [resetIntake]);

  const toggleMicrophone = useCallback(() => {
    const nextMuted = !micMuted;
    micMutedRef.current = nextMuted;
    streamRef.current?.getAudioTracks().forEach((track) => {
      track.enabled = !nextMuted;
    });
    setMicMuted(nextMuted);
  }, [micMuted]);

  const togglePause = useCallback(() => {
    const nextPaused = !sessionPausedRef.current;
    sessionPausedRef.current = nextPaused;
    setSessionPaused(nextPaused);

    if (nextPaused) {
      micMutedBeforePauseRef.current = micMuted;
      streamRef.current?.getAudioTracks().forEach((track) => {
        track.enabled = false;
      });
      if (sessionMode === "voice") {
        micMutedRef.current = true;
        setMicMuted(true);
      }
      if ((phase === "speaking" || phase === "thinking") && responseInProgressRef.current) {
        responseNeededAfterPauseRef.current = true;
        sendEvent({ type: "response.cancel" });
        if (sessionMode === "voice") sendEvent({ type: "output_audio_buffer.clear" });
      }
      setPhase("listening");
      return;
    }

    if (sessionMode === "voice") {
      streamRef.current?.getAudioTracks().forEach((track) => {
        track.enabled = !micMutedBeforePauseRef.current;
      });
      micMutedRef.current = micMutedBeforePauseRef.current;
      setMicMuted(micMutedBeforePauseRef.current);
    }
    setPhase("listening");
    if (responseNeededAfterPauseRef.current) {
      responseNeededAfterPauseRef.current = false;
      sendEvent({ type: "response.create" });
    }
  }, [micMuted, phase, sendEvent, sessionMode]);

  const enableVoiceMode = useCallback(async () => {
    const peer = peerRef.current;
    if (!peer || peer.connectionState === "closed") {
      setError("The conversation is no longer connected. Start a new intake to use voice.");
      return;
    }

    setError("");
    setSwitchingToVoice(true);
    let stream: MediaStream | null = null;

    try {
      stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
      });
      const track = stream.getAudioTracks()[0];
      if (!track) throw new Error("No microphone was found.");

      const audioTransceiver = peer.getTransceivers().find(
        (transceiver) => transceiver.receiver.track.kind === "audio",
      );
      if (audioTransceiver) {
        await audioTransceiver.sender.replaceTrack(track);
      } else {
        peer.addTrack(track, stream);
      }

      streamRef.current = stream;
      await attachAnalyser(stream, inputAnalyserRef);
      sendEvent({
        type: "session.update",
        session: { output_modalities: ["audio"] },
      });
      setSessionMode("voice");
      micMutedRef.current = false;
      setMicMuted(false);
    } catch (voiceError) {
      stream?.getTracks().forEach((track) => track.stop());
      setError(
        voiceError instanceof DOMException && voiceError.name === "NotAllowedError"
          ? "Microphone access was blocked. Allow it in your browser, then choose Use voice again."
          : voiceError instanceof Error
            ? voiceError.message
            : "The microphone could not be turned on.",
      );
    } finally {
      setSwitchingToVoice(false);
    }
  }, [attachAnalyser, sendEvent]);

  const fieldsBySection = useMemo(() => {
    const values = new Map(patient?.fields.map((field) => [field.fieldKey, field]));
    return INTAKE_FIELD_DEFINITIONS.reduce<Record<string, DisplayField[]>>((groups, definition) => {
      groups[definition.section] ??= [];
      const field = values.get(definition.key);
      groups[definition.section].push({
        key: definition.key,
        label: definition.patientLabel,
        value: field?.value || "",
        required: ESSENTIAL_FIELD_KEYS.has(definition.key),
        certainty: field?.certainty,
      });
      return groups;
    }, {});
  }, [patient]);

  const visibleFieldsBySection = useMemo(
    () => Object.fromEntries(Object.entries(fieldsBySection).map(([section, fields]) => [
      section,
      section === "Current concern"
        ? fields.filter((field) => PATIENT_TYPED_VISIT_FIELD_KEYS.has(field.key))
        : fields,
    ])),
    [fieldsBySection],
  );

  const allDisplayFields = useMemo(
    () => Object.values(visibleFieldsBySection).flat(),
    [visibleFieldsBySection],
  );
  const editingField = editingFieldKey
    ? allDisplayFields.find((field) => field.key === editingFieldKey) || null
    : null;

  const openFieldEditor = useCallback((field: DisplayField) => {
    setEditingFieldKey(field.key);
    setFieldDraft(
      field.key === "pronouns" && !["Male", "Female", "Other"].includes(field.value)
        ? ""
        : field.value,
    );
    window.requestAnimationFrame(() => {
      if (field.key === "pronouns") genderSelectRef.current?.focus();
      else fieldInputRef.current?.focus();
      if (window.matchMedia("(max-width: 900px)").matches) {
        intakePanelRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
      }
    });
  }, []);

  const openNextFormField = useCallback(() => {
    const nextRequiredKey = REQUIRED_INTAKE_FIELD_KEYS.find(
      (key) => !allDisplayFields.find((field) => field.key === key)?.value.trim(),
    );
    const nextField = allDisplayFields.find((field) => field.key === nextRequiredKey)
      || allDisplayFields.find((field) => !field.value.trim())
      || allDisplayFields[0];
    if (nextField) openFieldEditor(nextField);
  }, [allDisplayFields, openFieldEditor]);

  const saveFieldEntry = useCallback(async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const value = fieldDraft.trim();
    const currentField = editingField;
    const currentPatient = patient;
    if (!value || !currentField || !currentPatient || fieldSaving) return;

    const change: IntakeChange = {
      field: currentField.key,
      operation: "set",
      value,
      evidence: "Entered directly by the patient in the intake form.",
      certainty: currentField.value ? "corrected" : "explicit",
    };

    setFieldSaving(true);
    setError("");
    setPatient(withOptimisticChanges(currentPatient, [change]));
    setRecentFields(new Set([currentField.key]));

    try {
      const response = await fetch(`/api/patients/${encodeURIComponent(currentPatient.id)}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ changes: [change] }),
      });
      const result = await responseJson<{ patient: Patient }>(response);
      setPatient(result.patient);
      setEditingFieldKey(null);
      setFieldDraft("");
      window.setTimeout(() => setRecentFields(new Set()), 1800);

      const formMessage = `I entered ${currentField.label} in the intake form: ${value}`;
      if (channelRef.current?.readyState === "open") {
        if (phase === "speaking" && !sessionPausedRef.current) {
          sendEvent({ type: "response.cancel" });
        }
        setActiveSpeaker("patient");
        setCaptionFinalized({ patient: true, agent: true });
        if (!sessionPausedRef.current) setPhase("thinking");
        agentCaptionRef.current?.clear();
        sendEvent({
          type: "conversation.item.create",
          item: {
            type: "message",
            role: "user",
            content: [{ type: "input_text", text: formMessage }],
          },
        });
        if (sessionPausedRef.current) responseNeededAfterPauseRef.current = true;
        else sendEvent({ type: "response.create" });
      } else {
        queuedFormMessagesRef.current.push(formMessage);
      }
    } catch (fieldError) {
      setPatient(currentPatient);
      setError(fieldError instanceof Error ? fieldError.message : "That answer could not be saved.");
    } finally {
      setFieldSaving(false);
    }
  }, [editingField, fieldDraft, fieldSaving, patient, phase, sendEvent]);

  const beginTranscriptCorrection = useCallback((turn: SessionTurn) => {
    setEditingTranscriptId(turn.id);
    setTranscriptDraft(turn.text);
    setShowTranscriptHistory(true);
  }, []);

  const saveTranscriptCorrection = useCallback(async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const correctedText = transcriptDraft.trim();
    const turn = turns.find((item) => item.id === editingTranscriptId);
    const patientId = patientIdRef.current;
    if (!correctedText || !turn || turn.speaker !== "patient" || !patientId || transcriptSaving) return;

    setTranscriptSaving(true);
    setError("");
    try {
      const pendingSave = transcriptSavePromisesRef.current.get(turn.entryId);
      if (pendingSave) await pendingSave;
      const response = await fetch(`/api/patients/${encodeURIComponent(patientId)}/transcript`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ entryId: turn.entryId, text: correctedText }),
      });
      const result = await responseJson<{ text: string }>(response);
      setTurns((current) => current.map((item) => (
        item.id === turn.id ? { ...item, text: result.text } : item
      )));
      setEditingTranscriptId(null);
      setTranscriptDraft("");
    } catch (transcriptError) {
      setError(
        transcriptError instanceof Error
          ? transcriptError.message
          : "That transcript correction could not be saved.",
      );
    } finally {
      setTranscriptSaving(false);
    }
  }, [editingTranscriptId, transcriptDraft, transcriptSaving, turns]);

  const essentialCompleted = patient?.fields.filter(
    (field) => ESSENTIAL_FIELD_KEYS.has(field.fieldKey) && field.value.trim(),
  ).length || 0;
  const essentialProgress = Math.round(
    (essentialCompleted / REQUIRED_INTAKE_FIELD_KEYS.length) * 100,
  );
  const essentialComplete = essentialCompleted === REQUIRED_INTAKE_FIELD_KEYS.length;
  const active = phase !== "idle" && ["connecting", "listening", "thinking", "speaking"].includes(phase);
  const auraPhase: AuraPhase = phase === "idle" ? "listening" : phase;
  const patientIsSpeaking = phase === "listening"
    && activeSpeaker === "patient"
    && !captionFinalized.patient;
  const patientPlaceholder = sessionMode === "text"
    ? "Fill in any field on the right"
    : micMuted
      ? "Your microphone is off"
      : "Go ahead—I’m listening";
  const agentPlaceholder = phase === "connecting" ? "Joining the conversation…" : "One moment…";
  const visibleTurns = showTranscriptHistory ? turns.slice(-8).reverse() : turns.slice(-1).reverse();
  const lastFinalTurn = turns[turns.length - 1];

  const statusCopy = sessionPaused
    ? { label: "Paused", detail: "Resume when you’re ready" }
    : phase === "speaking"
    ? phaseCopy.speaking
    : phase === "connecting"
      ? phaseCopy.connecting
      : phase === "thinking"
        ? phaseCopy.thinking
        : phase === "listening" && patientIsSpeaking
          ? { label: "You’re speaking", detail: "Ditto is listening" }
          : phase === "listening" && sessionMode === "text"
            ? { label: "Your turn", detail: "Fill in any field on the right" }
            : phase === "listening" && micMuted
              ? { label: "Microphone off", detail: "Turn it on or fill in the form" }
              : phaseCopy[auraPhase];

  if (phase === "idle") {
    return (
      <>
        {showSubmittedNotice && (
          <div className="submitted-notice" role="status" aria-live="polite">
            <CheckCircle2 size={20} aria-hidden="true" />
            <span>
              <strong>Submitted</strong>
              Your intake was sent to your care team.
            </span>
          </div>
        )}
        <section className="patient-lobby page-shell">
          <div className="lobby-copy">
            <h1>Check in.</h1>
            <p>Answer a few questions to help your care team prepare for your visit.</p>

            <div className="lobby-actions">
              <button
                className="lobby-start-button"
                type="button"
                onClick={() => void startIntake("voice")}
              >
                Start intake <ArrowRight size={18} />
              </button>
            </div>

            <div className="lobby-help-row" aria-label="Intake controls">
              <span><CheckCircle2 size={15} /> About 5 minutes</span>
            </div>

            <div className="lobby-trust-notes">
              <p>
                <LockKeyhole size={16} />
                <span>Voice recordings are not stored.</span>
              </p>
              <p>
                <ShieldCheck size={16} />
                <span>A clinician reviews your intake before making care decisions.</span>
              </p>
            </div>
          </div>
        </section>
      </>
    );
  }

  if (phase === "complete" || phase === "ended") {
    const intakeComplete = patient?.status === "ready";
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
            {intakeComplete ? "Ready to submit" : "Intake paused"}
          </span>
          <h1>{intakeComplete ? "Review your intake." : "Your progress is saved."}</h1>
          <p>
            {intakeComplete
              ? "Check the details below. When everything looks right, submit it to your care team."
              : "Everything collected so far is below. Continue when you’re ready—your answers are still here."}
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
                <small>{intakeComplete ? "Final step" : "Session status"}</small>
                <strong>{intakeComplete ? "Review, then submit" : "Intake not completed"}</strong>
              </div>
            </div>

            {intakeComplete ? (
              <>
                <div className="end-summary-copy">
                  <h2>Summary for your care team</h2>
                  <p>{patient?.summary || "Your captured information is ready for clinician review."}</p>
                </div>
                <p className="end-review-note">
                  <ShieldCheck size={15} /> A clinician reviews the note and makes all care decisions.
                </p>
              </>
            ) : (
              <div className="end-summary-copy">
                <h2>This intake is unfinished</h2>
                <p>
                  Continue this same intake to add the missing details. You will not need to start over.
                </p>
              </div>
            )}

            <div className="end-action-stack">
              {intakeComplete ? (
                <>
                  <button className="end-restart-button" type="button" onClick={submitIntake}>
                    Submit intake <ArrowRight size={17} />
                  </button>
                  {patient && (
                    <button
                      className="end-secondary-button"
                      type="button"
                      onClick={() => void startIntake("text", patient)}
                    >
                      <Edit3 size={16} /> Make a correction
                    </button>
                  )}
                </>
              ) : patient ? (
                <button
                  className="end-restart-button"
                  type="button"
                  onClick={() => void startIntake(sessionMode, patient)}
                >
                  <ArrowRight size={17} /> Continue intake
                </button>
              ) : null}
            </div>
          </aside>
        </div>
      </section>
    );
  }

  return (
    <section className="voice-session-shell page-shell">
      <audio ref={audioRef} autoPlay className="sr-only" />
      {error && <div className="inline-alert session-alert"><AlertTriangle size={17} /><span>{error}</span></div>}

      <div className="voice-session-grid">
        <article className="conversation-stage">
          <header className="conversation-topbar">
            <div className="session-identity">
              <span className="session-brand-dot"><AudioLines size={18} /></span>
              <div>
                <strong>{patient?.displayName === "New patient" ? "Patient intake" : patient?.displayName}</strong>
                <span>{sessionMode === "text" ? "Typing mode" : "Voice conversation"}</span>
              </div>
            </div>
            <span className="session-audio-note">
              <ShieldCheck size={14} /> Voice audio is not saved
            </span>
          </header>

          <div className="aura-stage">
            <div className={`voice-turn-badge status-${auraPhase}`} aria-hidden="true">
              {phase === "speaking" ? <Volume2 size={18} /> : phase === "thinking" || phase === "connecting" ? (
                <LoaderCircle size={18} className="spin" />
              ) : phase === "error" ? <AlertTriangle size={18} /> : micMuted ? (
                <MicOff size={18} />
              ) : <Mic size={18} />}
            </div>
            <VoiceAura
              phase={auraPhase}
              muted={micMuted}
              inputAnalyser={inputAnalyserRef}
              outputAnalyser={outputAnalyserRef}
            />
            <div className="agent-state-copy" aria-live="polite">
              <strong>{statusCopy.label}</strong>
              {statusCopy.detail && <span>{statusCopy.detail}</span>}
            </div>
          </div>

          <div className="live-transcript-panel" aria-label="Live conversation transcript">
            <p className="sr-only" aria-live="polite" aria-atomic="true">
              {lastFinalTurn ? `${lastFinalTurn.speaker === "patient" ? "You" : "Ditto"}: ${lastFinalTurn.text}` : ""}
            </p>
            <div className="live-transcript-heading">
              <div>
                <span>Live captions</span>
                <small>Only the latest thought stays in focus</small>
              </div>
              {turns.length > 1 && (
                <button
                  type="button"
                  onClick={() => setShowTranscriptHistory((current) => !current)}
                  aria-expanded={showTranscriptHistory}
                >
                  {showTranscriptHistory ? "Show less" : "View conversation"}
                  {showTranscriptHistory ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
                </button>
              )}
            </div>
            <div
              className={`live-transcript-feed ${showTranscriptHistory ? "show-history" : ""} ${captionFinalized.agent ? "" : "agent-entering"}`}
              aria-live="off"
            >
              <div className={`live-transcript-turn turn-agent is-current ${captionFinalized.agent ? "is-hidden" : ""}`}>
                <span>D</span>
                <SmoothStreamingCaption
                  ref={agentCaptionRef}
                  active={!captionFinalized.agent}
                  adaptiveCatchUp={false}
                  charactersPerSecond={22}
                  placeholder={agentPlaceholder}
                  streaming={active && activeSpeaker === "agent"}
                />
              </div>
              <div className={`live-transcript-turn turn-patient is-current ${captionFinalized.patient ? "is-hidden" : ""}`}>
                <span>You</span>
                <SmoothStreamingCaption
                  ref={patientCaptionRef}
                  active={!captionFinalized.patient}
                  charactersPerSecond={48}
                  placeholder={patientPlaceholder}
                  streaming={active && activeSpeaker === "patient"}
                />
              </div>
              {visibleTurns.map((turn, index) => (
                <div
                  className={`live-transcript-turn turn-${turn.speaker} ${index === 0 ? "is-latest" : ""} ${turn.speaker === "patient" ? "is-correctable" : ""} ${editingTranscriptId === turn.id ? "is-editing" : ""}`}
                  key={turn.id}
                >
                  <span>{turn.speaker === "patient" ? "You" : "D"}</span>
                  {editingTranscriptId === turn.id ? (
                    <form className="transcript-correction-form" onSubmit={saveTranscriptCorrection}>
                      <label htmlFor={`transcript-${turn.id}`} className="sr-only">Correct your transcript</label>
                      <textarea
                        id={`transcript-${turn.id}`}
                        value={transcriptDraft}
                        onChange={(event) => setTranscriptDraft(event.target.value)}
                        rows={2}
                        autoFocus
                      />
                      <div>
                        <button
                          type="button"
                          onClick={() => {
                            setEditingTranscriptId(null);
                            setTranscriptDraft("");
                          }}
                        >
                          Cancel
                        </button>
                        <button type="submit" disabled={!transcriptDraft.trim() || transcriptSaving}>
                          {transcriptSaving ? <LoaderCircle size={13} className="spin" /> : <Check size={13} />}
                          {transcriptSaving ? "Saving…" : "Save"}
                        </button>
                      </div>
                    </form>
                  ) : (
                    <>
                      <p>{turn.text}</p>
                      {turn.speaker === "patient" && (
                        <button
                          type="button"
                          className="transcript-correct-button"
                          onClick={() => beginTranscriptCorrection(turn)}
                          aria-label={`Correct transcript: ${turn.text}`}
                          title="Correct transcript"
                        >
                          <Edit3 size={14} />
                        </button>
                      )}
                    </>
                  )}
                </div>
              ))}
            </div>
          </div>

          <div className="voice-control-dock" aria-label="Intake controls">
            {active ? (
              <>
                {sessionMode === "text" ? (
                  <button
                    type="button"
                    className="dock-button dock-voice-button"
                    onClick={() => void enableVoiceMode()}
                    disabled={switchingToVoice || sessionPaused}
                  >
                    {switchingToVoice ? <LoaderCircle size={18} className="spin" /> : <Mic size={18} />}
                    <span>{switchingToVoice ? "Starting mic…" : "Use voice"}</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    className={`dock-button ${micMuted ? "is-muted" : ""}`}
                    onClick={toggleMicrophone}
                    disabled={sessionPaused}
                    aria-label={micMuted ? "Turn microphone on" : "Turn microphone off"}
                  >
                    {micMuted ? <MicOff size={18} /> : <Mic size={18} />}
                    <span>{micMuted ? "Mic off" : "Mic on"}</span>
                  </button>
                )}
                <button
                  type="button"
                  className="dock-button dock-form-button"
                  onClick={openNextFormField}
                >
                  <Keyboard size={18} /> <span>Fill in form</span>
                </button>
                <button
                  type="button"
                  className={`dock-button dock-pause-button ${sessionPaused ? "is-active" : ""}`}
                  onClick={togglePause}
                  aria-pressed={sessionPaused}
                >
                  {sessionPaused ? <Play size={18} /> : <Pause size={18} />}
                  <span>{sessionPaused ? "Resume" : "Pause"}</span>
                </button>
                <button
                  type="button"
                  className="dock-end-button"
                  onClick={() => void endConversation()}
                  disabled={finishingIntake}
                  title="End intake and review"
                >
                  {finishingIntake ? <LoaderCircle size={16} className="spin" /> : <Square size={17} />}
                  <span>{finishingIntake ? "Preparing…" : "End"}</span>
                </button>
              </>
            ) : (
              essentialComplete ? (
                <button
                  className="dock-end-button"
                  type="button"
                  onClick={() => void endConversation()}
                  disabled={finishingIntake}
                >
                  {finishingIntake ? <LoaderCircle size={16} className="spin" /> : <Square size={17} />}
                  <span>{finishingIntake ? "Preparing…" : "End"}</span>
                </button>
              ) : (
                <button
                  className="dock-restart-button"
                  type="button"
                  onClick={() => patient && void startIntake(sessionMode, patient)}
                >
                  <ArrowRight size={17} /> Continue intake
                </button>
              )
            )}
          </div>
        </article>

        <aside ref={intakePanelRef} className="intake-note-panel" aria-label="Your intake form">
          <div className="intake-panel-heading">
            <div>
              <span className="product-kicker"><Sparkles size={13} /> Your intake</span>
              <h2>{sessionMode === "text" ? "Fill in your intake" : "Filling in as you talk"}</h2>
            </div>
            <span className="essential-progress-count">
              {essentialCompleted} of {REQUIRED_INTAKE_FIELD_KEYS.length} required
            </span>
          </div>
          <div className="essential-progress-track" aria-label={`${essentialProgress}% of required details complete`}>
            <span style={{ width: `${essentialProgress}%` }} />
          </div>
          <p className="intake-panel-intro">
            Choose any field to add or correct an answer. You do not have to wait for it to be asked.
          </p>

          {editingField && (
            <form id="intake-field-editor" className="intake-field-editor" onSubmit={saveFieldEntry}>
              <div>
                <label htmlFor="intake-field-value">
                  {editingField.label}
                  {editingField.required && <span aria-hidden="true">*</span>}
                </label>
                <small>{editingField.value ? "Update this answer" : "Add your answer"}</small>
              </div>
              {editingField.key === "pronouns" ? (
                <select
                  ref={genderSelectRef}
                  id="intake-field-value"
                  value={fieldDraft}
                  onChange={(event) => setFieldDraft(event.target.value)}
                >
                  <option value="" disabled>Select gender</option>
                  <option value="Male">Male</option>
                  <option value="Female">Female</option>
                  <option value="Other">Other</option>
                </select>
              ) : (
                <textarea
                  ref={fieldInputRef}
                  id="intake-field-value"
                  value={fieldDraft}
                  onChange={(event) => setFieldDraft(event.target.value)}
                  rows={2}
                  autoComplete="off"
                />
              )}
              <div className="intake-field-editor-actions">
                <button
                  type="button"
                  onClick={() => {
                    setEditingFieldKey(null);
                    setFieldDraft("");
                  }}
                >
                  Cancel
                </button>
                <button type="submit" disabled={!fieldDraft.trim() || fieldSaving}>
                  {fieldSaving ? <LoaderCircle size={15} className="spin" /> : <Check size={15} />}
                  {fieldSaving ? "Saving…" : "Save answer"}
                </button>
              </div>
            </form>
          )}

          <IntakeChecklist
            groups={visibleFieldsBySection}
            recentFields={recentFields}
            onEdit={openFieldEditor}
            selectedFieldKey={editingFieldKey}
          />

          <div className="intake-panel-footer">
            <ClipboardCheck size={14} /> {patient?.completedFields || 0} total details captured
            <span /> Transcript and answers are saved to your patient record.
          </div>
        </aside>
      </div>
    </section>
  );
}
