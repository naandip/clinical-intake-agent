"use client";

import {
  Activity,
  AlertCircle,
  ArrowUpRight,
  CalendarDays,
  Check,
  ChevronDown,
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
  Save,
  Search,
  Settings2,
  ShieldCheck,
  Sparkles,
  Stethoscope,
  UsersRound,
  X,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import {
  INTAKE_FIELD_DEFINITIONS,
  type IntakeField,
  type IntakeFieldKey,
  type Patient,
  type PatientListItem,
} from "@/lib/intake";
import type { VoiceProvider } from "@/lib/voice-provider";

type QueueFilter = "all" | "priority" | "seen";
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

async function sendJson<T>(
  url: string,
  method: "PATCH" | "POST",
  payload: Record<string, string>,
): Promise<T> {
  const response = await fetch(url, {
    method,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  const body = (await response.json()) as T & { error?: string };
  if (!response.ok) throw new Error(body.error || "The clinical record could not be saved.");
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

function displayGender(value: string | null) {
  if (!value) return "";
  const normalized = value.trim().toLowerCase();
  if (["she/her", "she", "female", "woman"].includes(normalized)) return "Female";
  if (["he/him", "he", "male", "man"].includes(normalized)) return "Male";
  return value;
}

const filterLabels: Array<{ id: QueueFilter; label: string }> = [
  { id: "all", label: "All" },
  { id: "priority", label: "Priority" },
  { id: "seen", label: "Seen" },
];

function matchesQueueFilter(item: PatientListItem, filter: QueueFilter) {
  if (filter === "seen") return item.status === "reviewed";
  if (item.status !== "ready") return false;
  return filter === "all" || item.urgency === "priority";
}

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
  const [voiceControlHost] = useState<HTMLElement | null>(() => (
    typeof document === "undefined" ? null : document.getElementById("doctor-voice-engine-control")
  ));
  const [waitingBrief, setWaitingBrief] = useState<WaitingRoomBrief | null>(null);
  const [loadingWaitingBrief, setLoadingWaitingBrief] = useState(true);
  const [waitingBriefError, setWaitingBriefError] = useState("");
  const [waitingBriefExpanded, setWaitingBriefExpanded] = useState(false);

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
      const doctorPatients = result.patients.filter(
        (item) => item.status === "ready" || item.status === "reviewed",
      );
      setPatients(doctorPatients);
      setSelectedId((current) => (
        doctorPatients.some((item) => item.id === current && matchesQueueFilter(item, filter))
          ? current
          : doctorPatients.find((item) => matchesQueueFilter(item, filter))?.id || ""
      ));
      setLastRefresh(new Date());
      setError("");
    } catch (listError) {
      setError(listError instanceof Error ? listError.message : "The patient queue could not be loaded.");
    } finally {
      setLoadingList(false);
    }
  }, [filter]);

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
      const matchesFilter = matchesQueueFilter(item, filter);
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
    all: patients.filter((item) => item.status === "ready").length,
    priority: patients.filter(
      (item) => item.status === "ready" && item.urgency === "priority",
    ).length,
    seen: patients.filter((item) => item.status === "reviewed").length,
  }), [patients]);

  const chartPatient = patient?.id === selectedId ? patient : null;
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

  const selectQueueFilter = useCallback((nextFilter: QueueFilter) => {
    setFilter(nextFilter);
    setQuery("");
    setTab("overview");
    setSelectedId(
      patients.find((item) => matchesQueueFilter(item, nextFilter))?.id || "",
    );
  }, [patients]);

  const handlePatientMovedToSeen = useCallback((seenPatient: Patient) => {
    const nextReadyPatient = patients.find(
      (item) => item.id !== seenPatient.id && item.status === "ready",
    );
    setPatients((current) => current.map((item) => (
      item.id === seenPatient.id
        ? { ...item, status: "reviewed", updatedAt: seenPatient.updatedAt }
        : item
    )));
    setPatient(null);
    setFilter("all");
    setSelectedId(nextReadyPatient?.id || "");
    setTab("overview");
    void loadWaitingBrief();
  }, [loadWaitingBrief, patients]);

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
      {voiceControlHost && createPortal(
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
        </button>,
        voiceControlHost,
      )}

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
                  <span>Original low-latency voice path using GPT Realtime, semantic turn detection, and the proven Ditto pacing.</span>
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
              <div className="voice-settings-actions">
                <button className="icon-button" type="button" onClick={refreshAll} aria-label="Refresh patient data">
                  <RefreshCw size={18} />
                </button>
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
          </div>
        </section>
      )}

      {error && <div className="inline-alert doctor-alert page-shell"><AlertCircle size={17} /><span>{error}</span></div>}

      <button
        className={`waiting-room-brief page-shell ${waitingBriefExpanded ? "is-expanded" : ""}`}
        type="button"
        aria-expanded={waitingBriefExpanded}
        aria-controls="waiting-room-brief-summary"
        onClick={() => setWaitingBriefExpanded((current) => !current)}
      >
        <div className="waiting-brief-icon"><Sparkles size={19} /></div>
        <div className="waiting-brief-content">
          <div className="waiting-brief-title">
            <div>
              <span>Queue brief</span>
              <h2>Waiting room, at a glance</h2>
            </div>
          </div>

          {loadingWaitingBrief && !waitingBrief ? (
            <p className="waiting-brief-status" id="waiting-room-brief-summary"><LoaderCircle className="spin" size={15} /> Reading the waiting room…</p>
          ) : waitingBrief ? (
            <p className="waiting-brief-summary" id="waiting-room-brief-summary">{waitingBrief.summary}</p>
          ) : (
            <p className="waiting-brief-summary is-unavailable" id="waiting-room-brief-summary">The queue brief is temporarily unavailable.</p>
          )}

          <div className="waiting-brief-meta">
            {waitingBrief && (
              <>
                <span>{waitingBrief.patientCount} patient{waitingBrief.patientCount === 1 ? "" : "s"} ready for review</span>
                <span>Generated {shortTime(waitingBrief.generatedAt)}</span>
              </>
            )}
            {waitingBriefError && <span className="waiting-brief-error"><AlertCircle size={13} /> {waitingBriefError}</span>}
          </div>
        </div>
        <ChevronDown className="waiting-brief-chevron" size={17} aria-hidden="true" />
      </button>

      <div className="clinical-workspace page-shell">
        <aside className="patient-queue">
          <div className="queue-header">
            <div className="queue-title">
              <div><UsersRound size={19} /><h2>Patient queue</h2></div>
              <span>{filteredPatients.length}</span>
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
                  onClick={() => selectQueueFilter(item.id)}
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
              <div className="empty-queue">
                <Filter size={22} />
                <p>{filter === "seen" ? "No seen records match this view." : "No patients match this view."}</p>
              </div>
            ) : filteredPatients.map((item) => (
              <button
                type="button"
                className={`patient-row ${selectedId === item.id ? "selected" : ""}`}
                key={item.id}
                onClick={() => {
                  setLoadingPatient(true);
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
                    {item.status === "reviewed" ? (
                      <span className="seen-label">Seen</span>
                    ) : item.urgency === "priority" && (
                      <span className="urgency-label urgency-priority">Priority</span>
                    )}
                    <span>{item.completedFields}/{item.totalFields} fields</span>
                  </span>
                </span>
                <ChevronRight className="patient-chevron" size={17} />
              </button>
            ))}
          </div>
          <div className="queue-footer">
            {filter === "seen" ? <Check size={13} /> : <span className="live-dot" />}
            {filter === "seen" ? "Seen records" : "Live queue"}
            <small>{lastRefresh ? `Updated ${lastRefresh.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}` : "Connecting…"}</small>
          </div>
        </aside>

        <article className="patient-chart">
          {loadingPatient && !chartPatient ? (
            <div className="chart-loading"><LoaderCircle className="spin" size={28} /><p>Opening patient chart…</p></div>
          ) : !chartPatient ? (
            <div className="chart-empty"><CircleUserRound size={38} /><h2>Select a patient</h2><p>The full intake will open here.</p></div>
          ) : (
            <>
              <div className="chart-header">
                <div className="chart-identity">
                  <span className={`chart-avatar urgency-${chartPatient.urgency}`}>{initials(chartPatient.displayName)}</span>
                  <div>
                    <div className="identity-name-line">
                      <h2>{chartPatient.displayName}</h2>
                    </div>
                    <p>
                      {fullDate(chartPatient.dateOfBirth)}
                      {chartPatient.pronouns ? ` · ${displayGender(chartPatient.pronouns)}` : ""}
                      {` · ${chartPatient.id}`}
                    </p>
                  </div>
                </div>
                <div className="chart-header-meta">
                  {chartPatient.urgency === "priority" && (
                    <span className="priority-chip"><span /> Priority</span>
                  )}
                  <small><Clock3 size={14} /> Updated {shortTime(chartPatient.updatedAt)}</small>
                </div>
              </div>

              <div className="chart-tabs" role="tablist">
                <button type="button" className={tab === "overview" ? "active" : ""} onClick={() => setTab("overview")}>
                  <ClipboardCheck size={16} /> Overview
                </button>
                <button type="button" className={tab === "history" ? "active" : ""} onClick={() => setTab("history")}>
                  <History size={16} /> Full history <span>{chartPatient.fields.length}</span>
                </button>
                <button type="button" className={tab === "transcript" ? "active" : ""} onClick={() => setTab("transcript")}>
                  <MessageSquareText size={16} /> Transcript <span>{chartPatient.transcript.length}</span>
                </button>
              </div>

              <div className="chart-content">
                {loadingPatient && <div className="chart-refreshing"><LoaderCircle className="spin" size={14} /> Updating</div>}
                {tab === "overview" && (
                  <OverviewTab
                    key={chartPatient.id}
                    patient={chartPatient}
                    values={values}
                    onPatientUpdated={setPatient}
                    onPatientMovedToSeen={handlePatientMovedToSeen}
                  />
                )}
                {tab === "history" && (
                  <HistoryTab groups={historyGroups} />
                )}
                {tab === "transcript" && (
                  <TranscriptTab patient={chartPatient} />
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

function OverviewTab({
  patient,
  values,
  onPatientUpdated,
  onPatientMovedToSeen,
}: {
  patient: Patient;
  values: Map<IntakeFieldKey, IntakeField>;
  onPatientUpdated: (patient: Patient) => void;
  onPatientMovedToSeen: (patient: Patient) => void;
}) {
  const [clinicianNotes, setClinicianNotes] = useState(patient.clinicianNotes);
  const [prescription, setPrescription] = useState(patient.prescription);
  const [savingRecord, setSavingRecord] = useState(false);
  const [movingToSeen, setMovingToSeen] = useState(false);
  const [recordSaved, setRecordSaved] = useState(false);
  const [recordError, setRecordError] = useState("");
  const highlightKeys: Array<{ key: IntakeFieldKey; icon: typeof Activity }> = [
    { key: "symptom_onset", icon: CalendarDays },
    { key: "severity", icon: HeartPulse },
    { key: "associated_symptoms", icon: Activity },
    { key: "medications", icon: Pill },
    { key: "allergies", icon: ShieldCheck },
  ];
  const recordChanged =
    clinicianNotes.trim() !== patient.clinicianNotes ||
    prescription.trim() !== patient.prescription;

  const saveClinicalRecord = useCallback(async () => {
    setSavingRecord(true);
    setRecordError("");
    setRecordSaved(false);
    try {
      const result = await sendJson<{ patient: Patient }>(
        `/api/patients/${encodeURIComponent(patient.id)}/clinical-record`,
        "PATCH",
        { clinicianNotes, prescription },
      );
      onPatientUpdated(result.patient);
      setRecordSaved(true);
    } catch (saveError) {
      setRecordError(
        saveError instanceof Error ? saveError.message : "The clinical record could not be saved.",
      );
    } finally {
      setSavingRecord(false);
    }
  }, [clinicianNotes, onPatientUpdated, patient.id, prescription]);

  const moveToSeen = useCallback(async () => {
    setMovingToSeen(true);
    setRecordError("");
    setRecordSaved(false);
    try {
      const result = await sendJson<{ patient: Patient }>(
        `/api/patients/${encodeURIComponent(patient.id)}/seen`,
        "POST",
        { clinicianNotes, prescription },
      );
      onPatientMovedToSeen(result.patient);
    } catch (moveError) {
      setRecordError(
        moveError instanceof Error ? moveError.message : "The patient could not be moved to Seen.",
      );
    } finally {
      setMovingToSeen(false);
    }
  }, [clinicianNotes, onPatientMovedToSeen, patient.id, prescription]);

  return (
    <div className="overview-layout">
      <section className="summary-card">
        <div className="section-label"><Sparkles size={15} /> AI-organized intake summary</div>
        <h3>{patient.primaryConcern}</h3>
        <p>{patient.summary}</p>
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

      <section className="clinical-record-card">
        <div className="clinical-record-heading">
          <div>
            <span className="section-label">Clinical record</span>
            <h3>Clinician notes and prescription</h3>
          </div>
          {patient.status === "reviewed" && (
            <span className="seen-record-badge"><Check size={13} /> Seen{patient.seenAt ? ` ${shortTime(patient.seenAt)}` : ""}</span>
          )}
        </div>

        <div className="clinical-record-grid">
          <label className="clinical-record-field">
            <span><FileText size={16} /> Clinician notes</span>
            <textarea
              value={clinicianNotes}
              onChange={(event) => {
                setClinicianNotes(event.target.value);
                setRecordSaved(false);
                setRecordError("");
              }}
              maxLength={8000}
              placeholder="Add assessment notes, follow-up details, or care instructions…"
            />
          </label>

          <label className="clinical-record-field">
            <span><Pill size={16} /> Prescription</span>
            <textarea
              value={prescription}
              onChange={(event) => {
                setPrescription(event.target.value);
                setRecordSaved(false);
                setRecordError("");
              }}
              maxLength={4000}
              placeholder="Add medication, dose, route, frequency, and duration…"
            />
          </label>
        </div>

        <div className="clinical-record-actions">
          <div className="clinical-record-message" aria-live="polite">
            {recordError ? (
              <span className="is-error"><AlertCircle size={14} /> {recordError}</span>
            ) : recordSaved ? (
              <span className="is-saved"><Check size={14} /> Clinical record saved</span>
            ) : patient.status === "reviewed" ? (
              <span>This record is stored under Seen.</span>
            ) : (
              <span>Save your work now or move the completed record to Seen.</span>
            )}
          </div>
          <button
            className="save-clinical-record"
            type="button"
            onClick={() => void saveClinicalRecord()}
            disabled={savingRecord || movingToSeen || !recordChanged}
          >
            {savingRecord ? <LoaderCircle className="spin" size={16} /> : <Save size={16} />}
            {savingRecord ? "Saving…" : "Save clinical record"}
          </button>
          {patient.status !== "reviewed" && (
            <button
              className="move-to-seen"
              type="button"
              onClick={() => void moveToSeen()}
              disabled={savingRecord || movingToSeen}
            >
              {movingToSeen ? <LoaderCircle className="spin" size={16} /> : <Check size={16} />}
              {movingToSeen ? "Moving…" : "Move patient to Seen"}
            </button>
          )}
        </div>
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
            {fields.map(({ definition, field }) => {
              const displayValue = definition.key === "pronouns"
                ? displayGender(field?.value ?? null)
                : field?.value;
              const sourceValue = definition.key === "pronouns"
                ? displayValue
                : field?.evidence?.replace(/^Patient reported:\s*/i, "");
              return (
                <div className={`history-row ${displayValue ? "" : "empty"}`} key={definition.key}>
                  <div className="history-label">{definition.label}</div>
                  <div className="history-value">
                    <p>{displayValue || "Not captured"}</p>
                    {field?.evidence && <small>Source note: {sourceValue}</small>}
                  </div>
                  <div className="history-certainty">
                    {field && displayValue ? <span className={`certainty-${field.certainty}`}><Check size={12} /> {field.certainty}</span> : <span>—</span>}
                  </div>
                </div>
              );
            })}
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
      </div>
      {patient.transcript.length > 0 ? (
        <div className="transcript-timeline">
          {patient.transcript.map((entry) => (
            <div className={`transcript-turn ${entry.speaker}`} key={entry.id}>
              <div className="transcript-speaker">
                <span>{entry.speaker === "patient" ? initials(patient.displayName) : "N"}</span>
                <div><strong>{entry.speaker === "patient" ? patient.displayName : "Ditto"}</strong><time>{shortTime(entry.createdAt)}</time></div>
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
