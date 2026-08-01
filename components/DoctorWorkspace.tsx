"use client";

import {
  Activity,
  AlertCircle,
  ArrowUpRight,
  CalendarDays,
  Check,
  ChevronRight,
  CircleUserRound,
  ClipboardCheck,
  Clock3,
  FileText,
  Filter,
  HeartPulse,
  History,
  LoaderCircle,
  MessageSquareText,
  Pill,
  Radio,
  RefreshCw,
  Search,
  Settings2,
  ShieldCheck,
  Sparkles,
  Stethoscope,
  UsersRound,
  X,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";
import {
  INTAKE_FIELD_DEFINITIONS,
  type IntakeField,
  type IntakeFieldKey,
  type Patient,
  type PatientListItem,
} from "@/lib/intake";
import type { VoiceProvider } from "@/lib/voice-provider";

type QueueFilter = "all" | "ready" | "in_progress" | "priority";
type ChartTab = "overview" | "history" | "transcript";
type WaitingRoomBrief = {
  summary: string;
  patientCount: number;
  model: string;
  generatedAt: string;
};

async function getJson<T>(url: string): Promise<T> {
  const response = await fetch(url, { cache: "no-store" });
  const body = (await response.json()) as T & { error?: string };
  if (!response.ok) throw new Error(body.error || "The patient record could not be loaded.");
  return body;
}

function parseDate(value: string) {
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) return new Date(`${value}T12:00:00`);
  const normalized = value.includes("T") ? value : `${value.replace(" ", "T")}Z`;
  return new Date(normalized);
}

function shortTime(value: string) {
  const date = parseDate(value);
  if (Number.isNaN(date.getTime())) return value;
  const today = new Date();
  const sameDay = date.toDateString() === today.toDateString();
  return sameDay
    ? date.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })
    : date.toLocaleDateString([], { month: "short", day: "numeric" });
}

function fullDate(value: string | null) {
  if (!value) return "Not captured";
  const date = parseDate(value);
  return Number.isNaN(date.getTime())
    ? value
    : date.toLocaleDateString([], { month: "long", day: "numeric", year: "numeric" });
}

function initials(name: string) {
  return name === "New patient"
    ? "NP"
    : name.split(/\s+/).slice(0, 2).map((part) => part[0]).join("").toUpperCase();
}

function fieldMap(fields: IntakeField[]) {
  return new Map(fields.map((field) => [field.fieldKey, field]));
}

const filterLabels: Array<{ id: QueueFilter; label: string }> = [
  { id: "all", label: "All" },
  { id: "ready", label: "Ready" },
  { id: "in_progress", label: "In progress" },
  { id: "priority", label: "Priority" },
];

export function DoctorWorkspace() {
  const [patients, setPatients] = useState<PatientListItem[]>([]);
  const [selectedId, setSelectedId] = useState("");
  const [patient, setPatient] = useState<Patient | null>(null);
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<QueueFilter>("all");
  const [tab, setTab] = useState<ChartTab>("overview");
  const [loadingList, setLoadingList] = useState(true);
  const [loadingPatient, setLoadingPatient] = useState(false);
  const [error, setError] = useState("");
  const [lastRefresh, setLastRefresh] = useState<Date | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [voiceProvider, setVoiceProvider] = useState<VoiceProvider>("openai");
  const [draftVoiceProvider, setDraftVoiceProvider] = useState<VoiceProvider>("openai");
  const [loadingSettings, setLoadingSettings] = useState(true);
  const [savingSettings, setSavingSettings] = useState(false);
  const [settingsError, setSettingsError] = useState("");
  const [settingsSaved, setSettingsSaved] = useState(false);
  const [waitingBrief, setWaitingBrief] = useState<WaitingRoomBrief | null>(null);
  const [loadingWaitingBrief, setLoadingWaitingBrief] = useState(true);
  const [waitingBriefError, setWaitingBriefError] = useState("");

  const loadVoiceSettings = useCallback(async () => {
    setLoadingSettings(true);
    try {
      const result = await getJson<{ provider: VoiceProvider }>("/api/settings/voice-provider");
      setVoiceProvider(result.provider);
      setDraftVoiceProvider(result.provider);
      setSettingsError("");
    } catch (settingsLoadError) {
      setSettingsError(
        settingsLoadError instanceof Error
          ? settingsLoadError.message
          : "Voice settings could not be loaded.",
      );
    } finally {
      setLoadingSettings(false);
    }
  }, []);

  const loadList = useCallback(async (silent = false) => {
    if (!silent) setLoadingList(true);
    try {
      const result = await getJson<{ patients: PatientListItem[] }>("/api/patients");
      setPatients(result.patients);
      setSelectedId((current) => current || result.patients[0]?.id || "");
      setLastRefresh(new Date());
      setError("");
    } catch (listError) {
      setError(listError instanceof Error ? listError.message : "The patient queue could not be loaded.");
    } finally {
      setLoadingList(false);
    }
  }, []);

  const loadWaitingBrief = useCallback(async () => {
    setLoadingWaitingBrief(true);
    setWaitingBriefError("");
    try {
      const response = await fetch("/api/doctor/waiting-summary", {
        method: "POST",
        cache: "no-store",
      });
      const result = (await response.json()) as WaitingRoomBrief & { error?: string };
      if (!response.ok || !result.summary) {
        throw new Error(result.error || "The waiting-room brief could not be generated.");
      }
      setWaitingBrief(result);
    } catch (briefError) {
      setWaitingBriefError(
        briefError instanceof Error
          ? briefError.message
          : "The waiting-room brief could not be generated.",
      );
    } finally {
      setLoadingWaitingBrief(false);
    }
  }, []);

  const loadPatient = useCallback(async (id: string, silent = false) => {
    if (!id) return;
    if (!silent) setLoadingPatient(true);
    try {
      const result = await getJson<{ patient: Patient }>(`/api/patients/${encodeURIComponent(id)}`);
      setPatient(result.patient);
      setError("");
    } catch (patientError) {
      setError(patientError instanceof Error ? patientError.message : "The patient chart could not be loaded.");
    } finally {
      setLoadingPatient(false);
    }
  }, []);

  useEffect(() => {
    const initial = window.setTimeout(() => void loadList(), 0);
    const interval = window.setInterval(() => void loadList(true), 12_000);
    return () => {
      window.clearTimeout(initial);
      window.clearInterval(interval);
    };
  }, [loadList]);

  useEffect(() => {
    const initial = window.setTimeout(() => void loadVoiceSettings(), 0);
    return () => window.clearTimeout(initial);
  }, [loadVoiceSettings]);

  useEffect(() => {
    const initial = window.setTimeout(() => void loadWaitingBrief(), 0);
    return () => window.clearTimeout(initial);
  }, [loadWaitingBrief]);

  useEffect(() => {
    if (!selectedId) return;
    const initial = window.setTimeout(() => void loadPatient(selectedId), 0);
    const interval = window.setInterval(() => void loadPatient(selectedId, true), 12_000);
    return () => {
      window.clearTimeout(initial);
      window.clearInterval(interval);
    };
  }, [loadPatient, selectedId]);

  const filteredPatients = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return patients.filter((item) => {
      const matchesFilter =
        filter === "all" ||
        (filter === "priority" ? item.urgency === "priority" : item.status === filter);
      const matchesQuery = !needle || [
        item.displayName,
        item.primaryConcern,
        item.suggestedSpecialty,
        item.id,
      ].some((value) => value.toLowerCase().includes(needle));
      return matchesFilter && matchesQuery;
    });
  }, [filter, patients, query]);

  const counts = useMemo(() => ({
    all: patients.length,
    ready: patients.filter((item) => item.status === "ready").length,
    in_progress: patients.filter((item) => item.status === "in_progress").length,
    priority: patients.filter((item) => item.urgency === "priority").length,
  }), [patients]);

  const values = useMemo(() => fieldMap(patient?.fields ?? []), [patient]);
  const historyGroups = useMemo(() => {
    return INTAKE_FIELD_DEFINITIONS.reduce<Record<string, Array<{
      definition: (typeof INTAKE_FIELD_DEFINITIONS)[number];
      field?: IntakeField;
    }>>>((groups, definition) => {
      groups[definition.section] ??= [];
      groups[definition.section].push({ definition, field: values.get(definition.key) });
      return groups;
    }, {});
  }, [values]);

  const refreshAll = useCallback(() => {
    void loadList(true);
    if (selectedId) void loadPatient(selectedId, true);
  }, [loadList, loadPatient, selectedId]);

  const saveVoiceSettings = useCallback(async () => {
    setSavingSettings(true);
    setSettingsError("");
    setSettingsSaved(false);
    try {
      const response = await fetch("/api/settings/voice-provider", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ provider: draftVoiceProvider }),
      });
      const result = (await response.json()) as { provider?: VoiceProvider; error?: string };
      if (!response.ok || !result.provider) {
        throw new Error(result.error || "Voice settings could not be saved.");
      }
      setVoiceProvider(result.provider);
      setDraftVoiceProvider(result.provider);
      setSettingsSaved(true);
      window.setTimeout(() => setSettingsSaved(false), 2200);
    } catch (settingsSaveError) {
      setSettingsError(
        settingsSaveError instanceof Error
          ? settingsSaveError.message
          : "Voice settings could not be saved.",
      );
    } finally {
      setSavingSettings(false);
    }
  }, [draftVoiceProvider]);

  return (
    <section className="doctor-shell">
      <header className="workspace-heading page-shell">
        <div>
          <span className="eyebrow"><Activity size={14} /> Clinical intake workspace</span>
          <h1>Good morning, Dr. Rivera</h1>
          <p>Prioritized patient context, with every detail one click away.</p>
        </div>
        <div className="workspace-summary">
          <div><span>{counts.ready}</span><small>Ready to review</small></div>
          <div><span>{counts.priority}</span><small>Priority</small></div>
          <button
            className={`voice-settings-trigger ${settingsOpen ? "active" : ""}`}
            type="button"
            onClick={() => setSettingsOpen((current) => !current)}
            aria-expanded={settingsOpen}
          >
            <Settings2 size={17} />
            <span>
              <small>Voice engine</small>
              <strong>{loadingSettings ? "Loading…" : voiceProvider === "openai" ? "OpenAI" : "Inworld"}</strong>
            </span>
          </button>
          <button className="icon-button" type="button" onClick={refreshAll} aria-label="Refresh patient data">
            <RefreshCw size={18} />
          </button>
        </div>
      </header>

      {settingsOpen && (
        <section className="voice-settings-panel page-shell" aria-label="Admin voice settings">
          <div className="voice-settings-card">
            <div className="voice-settings-heading">
              <div className="voice-settings-icon"><Radio size={19} /></div>
              <div>
                <span>Admin settings</span>
                <h2>Realtime voice provider</h2>
                <p>Choose the engine used when a patient starts a new intake.</p>
              </div>
              <button
                className="settings-close"
                type="button"
                onClick={() => {
                  setDraftVoiceProvider(voiceProvider);
                  setSettingsError("");
                  setSettingsOpen(false);
                }}
                aria-label="Close admin settings"
              >
                <X size={18} />
              </button>
            </div>

            <div className="voice-provider-options" aria-label="Available voice providers">
              <button
                className={`voice-provider-option ${draftVoiceProvider === "openai" ? "selected" : ""}`}
                type="button"
                onClick={() => {
                  setDraftVoiceProvider("openai");
                  setSettingsSaved(false);
                }}
                aria-pressed={draftVoiceProvider === "openai"}
                disabled={loadingSettings}
              >
                <span className="provider-radio"><span /></span>
                <span className="provider-copy">
                  <span className="provider-title">
                    <strong>OpenAI Realtime</strong>
                    <small>Recommended default</small>
                  </span>
                  <span>Original low-latency voice path using GPT Realtime, semantic turn detection, and the proven Nursai pacing.</span>
                </span>
                {voiceProvider === "openai" && <span className="active-provider-badge"><Check size={12} /> Active</span>}
              </button>

              <button
                className={`voice-provider-option ${draftVoiceProvider === "inworld" ? "selected" : ""}`}
                type="button"
                onClick={() => {
                  setDraftVoiceProvider("inworld");
                  setSettingsSaved(false);
                }}
                aria-pressed={draftVoiceProvider === "inworld"}
                disabled={loadingSettings}
              >
                <span className="provider-radio"><span /></span>
                <span className="provider-copy">
                  <span className="provider-title">
                    <strong>Inworld Realtime</strong>
                    <small>Optional</small>
                  </span>
                  <span>Ready for future evaluation. Requires an Inworld account with Realtime tool calling enabled and sufficient credits.</span>
                </span>
                {voiceProvider === "inworld" && <span className="active-provider-badge"><Check size={12} /> Active</span>}
              </button>
            </div>

            {settingsError && (
              <div className="voice-settings-message is-error"><AlertCircle size={15} /> {settingsError}</div>
            )}

            <div className="voice-settings-footer">
              <p><ShieldCheck size={14} /> Changes apply to new intake sessions only. Active calls are not interrupted.</p>
              <button
                className="save-settings-button"
                type="button"
                onClick={() => void saveVoiceSettings()}
                disabled={loadingSettings || savingSettings || draftVoiceProvider === voiceProvider}
              >
                {savingSettings ? <LoaderCircle className="spin" size={16} /> : settingsSaved ? <Check size={16} /> : <Settings2 size={16} />}
                {savingSettings ? "Saving…" : settingsSaved ? "Saved" : "Save provider"}
              </button>
            </div>
          </div>
        </section>
      )}

      {error && <div className="inline-alert doctor-alert page-shell"><AlertCircle size={17} /><span>{error}</span></div>}

      <section className="waiting-room-brief page-shell" aria-label="Tenstorrent waiting-room brief">
        <div className="waiting-brief-icon"><Sparkles size={19} /></div>
        <div className="waiting-brief-content">
          <div className="waiting-brief-title">
            <div>
              <span>Tenstorrent queue brief</span>
              <h2>Waiting room, at a glance</h2>
            </div>
            <span className="waiting-brief-model">Qwen3 32B</span>
          </div>

          {loadingWaitingBrief && !waitingBrief ? (
            <p className="waiting-brief-status"><LoaderCircle className="spin" size={15} /> Reading the waiting room…</p>
          ) : waitingBrief ? (
            <p className="waiting-brief-summary">{waitingBrief.summary}</p>
          ) : (
            <p className="waiting-brief-summary is-unavailable">The queue brief is temporarily unavailable.</p>
          )}

          <div className="waiting-brief-meta">
            {waitingBrief && (
              <>
                <span>{waitingBrief.patientCount} patient{waitingBrief.patientCount === 1 ? "" : "s"} waiting</span>
                <span>Generated {shortTime(waitingBrief.generatedAt)}</span>
              </>
            )}
            {waitingBriefError && <span className="waiting-brief-error"><AlertCircle size={13} /> {waitingBriefError}</span>}
          </div>
        </div>
        <button
          className="waiting-brief-refresh"
          type="button"
          onClick={() => void loadWaitingBrief()}
          disabled={loadingWaitingBrief}
          aria-label="Refresh the Tenstorrent waiting-room brief"
        >
          <RefreshCw className={loadingWaitingBrief ? "spin" : ""} size={16} />
          <span>Refresh brief</span>
        </button>
      </section>

      <div className="clinical-workspace page-shell">
        <aside className="patient-queue">
          <div className="queue-header">
            <div className="queue-title">
              <div><UsersRound size={19} /><h2>Patient queue</h2></div>
              <span>{patients.length}</span>
            </div>
            <label className="search-box">
              <Search size={17} />
              <input
                type="search"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder="Search name, concern, specialty…"
              />
            </label>
            <div className="queue-filters" aria-label="Filter patients">
              {filterLabels.map((item) => (
                <button
                  type="button"
                  key={item.id}
                  className={filter === item.id ? "active" : ""}
                  onClick={() => setFilter(item.id)}
                >
                  {item.label}<span>{counts[item.id]}</span>
                </button>
              ))}
            </div>
          </div>

          <div className="patient-list">
            {loadingList && patients.length === 0 ? (
              <div className="queue-loading"><LoaderCircle className="spin" size={22} /> Loading the queue…</div>
            ) : filteredPatients.length === 0 ? (
              <div className="empty-queue"><Filter size={22} /><p>No patients match this view.</p></div>
            ) : filteredPatients.map((item) => (
              <button
                type="button"
                className={`patient-row ${selectedId === item.id ? "selected" : ""}`}
                key={item.id}
                onClick={() => {
                  setSelectedId(item.id);
                  setTab("overview");
                }}
              >
                <span className={`patient-avatar urgency-${item.urgency}`}>{initials(item.displayName)}</span>
                <span className="patient-row-body">
                  <span className="patient-row-top">
                    <strong>{item.displayName}</strong>
                    <time>{shortTime(item.updatedAt)}</time>
                  </span>
                  <span className="patient-concern">{item.primaryConcern}</span>
                  <span className="patient-row-meta">
                    <span className={`status-pill status-${item.status}`}>{item.status.replace("_", " ")}</span>
                    {item.urgency !== "routine" && (
                      <span className={`urgency-label urgency-${item.urgency}`}>{item.urgency}</span>
                    )}
                    <span>{item.completedFields}/{item.totalFields} fields</span>
                  </span>
                </span>
                <ChevronRight className="patient-chevron" size={17} />
              </button>
            ))}
          </div>
          <div className="queue-footer">
            <span className="live-dot" /> Live queue
            <small>{lastRefresh ? `Updated ${lastRefresh.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}` : "Connecting…"}</small>
          </div>
        </aside>

        <article className="patient-chart">
          {loadingPatient && !patient ? (
            <div className="chart-loading"><LoaderCircle className="spin" size={28} /><p>Opening patient chart…</p></div>
          ) : !patient ? (
            <div className="chart-empty"><CircleUserRound size={38} /><h2>Select a patient</h2><p>The full intake will open here.</p></div>
          ) : (
            <>
              <div className="chart-header">
                <div className="chart-identity">
                  <span className={`chart-avatar urgency-${patient.urgency}`}>{initials(patient.displayName)}</span>
                  <div>
                    <div className="identity-name-line">
                      <h2>{patient.displayName}</h2>
                      <span className={`status-pill status-${patient.status}`}>{patient.status.replace("_", " ")}</span>
                    </div>
                    <p>
                      {fullDate(patient.dateOfBirth)}
                      {patient.pronouns ? ` · ${patient.pronouns}` : ""}
                      {` · ${patient.id}`}
                    </p>
                  </div>
                </div>
                <div className="chart-header-meta">
                  <span className={`priority-chip priority-${patient.urgency}`}>
                    <span /> {patient.urgency === "priority" ? "Priority review" : patient.urgency === "soon" ? "Review soon" : "Routine"}
                  </span>
                  <small><Clock3 size={14} /> Updated {shortTime(patient.updatedAt)}</small>
                </div>
              </div>

              <div className="chart-tabs" role="tablist">
                <button type="button" className={tab === "overview" ? "active" : ""} onClick={() => setTab("overview")}>
                  <ClipboardCheck size={16} /> Overview
                </button>
                <button type="button" className={tab === "history" ? "active" : ""} onClick={() => setTab("history")}>
                  <History size={16} /> Full history <span>{patient.fields.length}</span>
                </button>
                <button type="button" className={tab === "transcript" ? "active" : ""} onClick={() => setTab("transcript")}>
                  <MessageSquareText size={16} /> Transcript <span>{patient.transcript.length}</span>
                </button>
              </div>

              <div className="chart-content">
                {loadingPatient && <div className="chart-refreshing"><LoaderCircle className="spin" size={14} /> Updating</div>}
                {tab === "overview" && (
                  <OverviewTab patient={patient} values={values} />
                )}
                {tab === "history" && (
                  <HistoryTab groups={historyGroups} />
                )}
                {tab === "transcript" && (
                  <TranscriptTab patient={patient} />
                )}
              </div>
            </>
          )}
        </article>
      </div>
      <p className="prototype-note page-shell"><ShieldCheck size={14} /> Prototype workspace with synthetic patient data. Clinical review remains required.</p>
    </section>
  );
}

function OverviewTab({ patient, values }: { patient: Patient; values: Map<IntakeFieldKey, IntakeField> }) {
  const highlightKeys: Array<{ key: IntakeFieldKey; icon: typeof Activity }> = [
    { key: "symptom_onset", icon: CalendarDays },
    { key: "severity", icon: HeartPulse },
    { key: "associated_symptoms", icon: Activity },
    { key: "medications", icon: Pill },
    { key: "allergies", icon: ShieldCheck },
  ];

  return (
    <div className="overview-layout">
      <section className="summary-card">
        <div className="section-label"><Sparkles size={15} /> AI-organized intake summary</div>
        <h3>{patient.primaryConcern}</h3>
        <p>{patient.summary}</p>
        <div className="summary-footer">
          <span><FileText size={15} /> Based on {patient.completedFields} captured fields</span>
          <span><Check size={15} /> Source details available</span>
        </div>
      </section>

      <section className={`routing-card routing-${patient.urgency}`}>
        <div className="routing-icon"><Stethoscope size={23} /></div>
        <div>
          <span>Suggested routing</span>
          <h3>{patient.suggestedSpecialty}</h3>
          <p>{patient.routingReason}</p>
        </div>
        <ArrowUpRight size={20} />
      </section>

      <section className="at-a-glance">
        <div className="section-heading-row">
          <div><span className="section-label">At a glance</span><h3>Reported details</h3></div>
          <span>{patient.completedFields}/{patient.totalFields} captured</span>
        </div>
        <div className="glance-grid">
          {highlightKeys.map(({ key, icon: Icon }) => {
            const definition = INTAKE_FIELD_DEFINITIONS.find((item) => item.key === key)!;
            const field = values.get(key);
            return (
              <div className={`glance-item ${field?.value ? "" : "muted"}`} key={key}>
                <span className="glance-icon"><Icon size={17} /></span>
                <div><small>{definition.label}</small><p>{field?.value || "Not captured"}</p></div>
              </div>
            );
          })}
        </div>
      </section>

      <section className="source-preview">
        <div className="section-heading-row">
          <div><span className="section-label">Conversation trail</span><h3>Latest source context</h3></div>
          <span>{patient.transcript.length} turns</span>
        </div>
        {patient.transcript.length > 0 ? (
          <div className="mini-transcript">
            {patient.transcript.slice(-3).map((entry) => (
              <div key={entry.id} className={`mini-turn ${entry.speaker}`}>
                <span>{entry.speaker === "patient" ? initials(patient.displayName) : "N"}</span>
                <p>{entry.text}</p>
              </div>
            ))}
          </div>
        ) : <p className="empty-copy">No transcript turns have been saved yet.</p>}
      </section>
    </div>
  );
}

function HistoryTab({ groups }: {
  groups: Record<string, Array<{
    definition: (typeof INTAKE_FIELD_DEFINITIONS)[number];
    field?: IntakeField;
  }>>;
}) {
  return (
    <div className="history-layout">
      <div className="history-intro">
        <div><span className="section-label">Structured intake</span><h3>Full patient history</h3></div>
        <p>Every captured value stays linked to the patient statement that supported it.</p>
      </div>
      {Object.entries(groups).map(([section, fields]) => (
        <section className="history-section" key={section}>
          <div className="history-section-title"><span>{section}</span><small>{fields.filter(({ field }) => field?.value).length}/{fields.length} captured</small></div>
          <div className="history-table">
            {fields.map(({ definition, field }) => (
              <div className={`history-row ${field?.value ? "" : "empty"}`} key={definition.key}>
                <div className="history-label">{definition.label}</div>
                <div className="history-value">
                  <p>{field?.value || "Not captured"}</p>
                  {field?.evidence && <small>Source: “{field.evidence.replace(/^Patient reported:\s*/i, "")}”</small>}
                </div>
                <div className="history-certainty">
                  {field?.value ? <span className={`certainty-${field.certainty}`}><Check size={12} /> {field.certainty}</span> : <span>—</span>}
                </div>
              </div>
            ))}
          </div>
        </section>
      ))}
    </div>
  );
}

function TranscriptTab({ patient }: { patient: Patient }) {
  return (
    <div className="transcript-layout">
      <div className="transcript-intro">
        <div><span className="section-label">Source conversation</span><h3>Voice intake transcript</h3></div>
        <p>Use the transcript to inspect phrasing and verify the structured summary.</p>
      </div>
      {patient.transcript.length > 0 ? (
        <div className="transcript-timeline">
          {patient.transcript.map((entry) => (
            <div className={`transcript-turn ${entry.speaker}`} key={entry.id}>
              <div className="transcript-speaker">
                <span>{entry.speaker === "patient" ? initials(patient.displayName) : "N"}</span>
                <div><strong>{entry.speaker === "patient" ? patient.displayName : "Nursai"}</strong><time>{shortTime(entry.createdAt)}</time></div>
              </div>
              <p>{entry.text}</p>
            </div>
          ))}
        </div>
      ) : (
        <div className="transcript-empty"><MessageSquareText size={28} /><h4>No conversation turns yet</h4><p>The transcript will appear as the voice intake progresses.</p></div>
      )}
    </div>
  );
}
