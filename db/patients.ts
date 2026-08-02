import { env } from "cloudflare:workers";
import {
  INTAKE_FIELD_DEFINITIONS,
  INTAKE_FIELD_MAP,
  type IntakeChange,
  type IntakeField,
  type IntakeFieldKey,
  type Patient,
  type PatientListItem,
  type TranscriptEntry,
} from "../lib/intake";

type PatientRow = {
  id: string;
  display_name: string;
  date_of_birth: string | null;
  pronouns: string | null;
  status: Patient["status"];
  urgency: Patient["urgency"];
  primary_concern: string;
  summary: string;
  suggested_specialty: string;
  routing_reason: string;
  completed_fields: number;
  total_fields: number;
  version: number;
  started_at: string;
  updated_at: string;
  completed_at: string | null;
  last_transcript?: string | null;
};

type FieldRow = {
  patient_id: string;
  field_key: IntakeFieldKey;
  section: string;
  label: string;
  value: string;
  evidence: string;
  certainty: IntakeField["certainty"];
  updated_at: string;
};

type TranscriptRow = {
  id: string;
  patient_id: string;
  speaker: TranscriptEntry["speaker"];
  text: string;
  created_at: string;
};

type ClinicianRecordRow = {
  patient_id: string;
  clinician_notes: string;
  prescription: string;
  seen_at: string | null;
  updated_at: string;
};

function getD1(): D1Database {
  const database = (env as unknown as { DB?: D1Database }).DB;
  if (!database) {
    throw new Error("The patient database is not available.");
  }
  return database;
}

let schemaReady: Promise<void> | null = null;

export function ensureDatabase(): Promise<void> {
  schemaReady ??= initializeDatabase();
  return schemaReady;
}

async function initializeDatabase() {
  const database = getD1();
  await database.batch([
    database.prepare(`CREATE TABLE IF NOT EXISTS patients (
      id TEXT PRIMARY KEY,
      display_name TEXT NOT NULL DEFAULT 'New patient',
      date_of_birth TEXT,
      pronouns TEXT,
      status TEXT NOT NULL DEFAULT 'in_progress',
      urgency TEXT NOT NULL DEFAULT 'routine',
      primary_concern TEXT NOT NULL DEFAULT 'Intake in progress',
      summary TEXT NOT NULL DEFAULT 'Voice intake is still in progress.',
      suggested_specialty TEXT NOT NULL DEFAULT 'Primary care',
      routing_reason TEXT NOT NULL DEFAULT 'Awaiting a completed intake.',
      completed_fields INTEGER NOT NULL DEFAULT 0,
      total_fields INTEGER NOT NULL DEFAULT 16,
      version INTEGER NOT NULL DEFAULT 1,
      started_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      completed_at TEXT
    )`),
    database.prepare(`CREATE TABLE IF NOT EXISTS intake_fields (
      patient_id TEXT NOT NULL,
      field_key TEXT NOT NULL,
      section TEXT NOT NULL,
      label TEXT NOT NULL,
      value TEXT NOT NULL DEFAULT '',
      evidence TEXT NOT NULL DEFAULT '',
      certainty TEXT NOT NULL DEFAULT 'explicit',
      updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      PRIMARY KEY (patient_id, field_key),
      FOREIGN KEY (patient_id) REFERENCES patients(id) ON DELETE CASCADE
    )`),
    database.prepare(`CREATE TABLE IF NOT EXISTS transcript_entries (
      id TEXT PRIMARY KEY,
      patient_id TEXT NOT NULL,
      speaker TEXT NOT NULL,
      text TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (patient_id) REFERENCES patients(id) ON DELETE CASCADE
    )`),
    database.prepare(`CREATE TABLE IF NOT EXISTS clinician_records (
      patient_id TEXT PRIMARY KEY,
      clinician_notes TEXT NOT NULL DEFAULT '',
      prescription TEXT NOT NULL DEFAULT '',
      seen_at TEXT,
      updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (patient_id) REFERENCES patients(id) ON DELETE CASCADE
    )`),
    database.prepare(`CREATE TABLE IF NOT EXISTS app_settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL,
      updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    )`),
    database.prepare(
      "CREATE INDEX IF NOT EXISTS patients_updated_at_idx ON patients(updated_at DESC)",
    ),
    database.prepare(
      "CREATE INDEX IF NOT EXISTS transcript_patient_idx ON transcript_entries(patient_id, created_at)",
    ),
  ]);
  await seedDemoData(database);
}

const DEMO_PATIENTS = [
  {
    id: "PT-1048",
    name: "Maya Chen",
    dob: "1992-04-18",
    pronouns: "she/her",
    status: "ready",
    urgency: "priority",
    concern: "Intermittent chest pressure and shortness of breath",
    summary:
      "Three days of intermittent central chest pressure, rated 7/10 at worst, with shortness of breath on exertion. Episodes last 5–10 minutes and improve with rest. Denies fever. Reports a family history of early coronary disease.",
    specialty: "Cardiology",
    routing:
      "Exertional chest symptoms and family history warrant prompt clinician review.",
    completed: 14,
    updated: "2026-08-01 09:42:00",
  },
  {
    id: "PT-1039",
    name: "Daniel Brooks",
    dob: "1974-11-03",
    pronouns: "he/him",
    status: "ready",
    urgency: "routine",
    concern: "Persistent right knee pain after running",
    summary:
      "Six weeks of right anterior knee pain after increasing running mileage. Worse on stairs and after prolonged sitting, improved by rest and ice. No acute injury, locking, fever, or visible swelling.",
    specialty: "Sports medicine",
    routing: "Mechanical, activity-related knee symptoms without reported red flags.",
    completed: 15,
    updated: "2026-08-01 08:18:00",
  },
  {
    id: "PT-1027",
    name: "Aisha Patel",
    dob: "1998-02-22",
    pronouns: "she/her",
    status: "in_progress",
    urgency: "soon",
    concern: "Increasing migraine frequency",
    summary:
      "Intake in progress. Patient reports headaches have increased from monthly to weekly and are sometimes accompanied by visual changes and nausea.",
    specialty: "Neurology",
    routing: "Change in headache frequency and associated visual symptoms need review.",
    completed: 9,
    updated: "2026-08-01 07:55:00",
  },
  {
    id: "PT-1012",
    name: "Luis Ramirez",
    dob: "1985-07-09",
    pronouns: "he/him",
    status: "reviewed",
    urgency: "routine",
    concern: "Recurring upper abdominal discomfort after meals",
    summary:
      "Two months of burning upper abdominal discomfort after large or spicy meals, sometimes with sour taste. Improved with antacids. No reported vomiting, black stools, unintentional weight loss, or dysphagia.",
    specialty: "Primary care",
    routing: "Stable meal-related symptoms appropriate for initial primary-care evaluation.",
    completed: 16,
    updated: "2026-07-31 16:24:00",
  },
] as const;

const DEMO_FIELDS: Record<string, Partial<Record<IntakeFieldKey, string>>> = {
  "PT-1048": {
    full_name: "Maya Chen",
    date_of_birth: "April 18, 1992",
    pronouns: "she/her",
    reason_for_visit: "Chest pressure with shortness of breath",
    symptom_onset: "Started three days ago; intermittent 5–10 minute episodes",
    symptom_location: "Center of chest",
    symptom_quality: "Pressure and tightness",
    severity: "7 out of 10 at worst",
    aggravating_factors: "Walking uphill or climbing stairs",
    relieving_factors: "Rest",
    associated_symptoms: "Shortness of breath; denies fever",
    medications: "Combined oral contraceptive; occasional ibuprofen",
    allergies: "Penicillin — rash",
    medical_history: "No known heart disease",
    family_history: "Father had a heart attack at 49",
  },
  "PT-1039": {
    full_name: "Daniel Brooks",
    date_of_birth: "November 3, 1974",
    reason_for_visit: "Right knee pain",
    symptom_onset: "Six weeks after increasing running mileage",
    symptom_location: "Front of right knee",
    symptom_quality: "Dull ache",
    severity: "5 out of 10",
    aggravating_factors: "Stairs, running, prolonged sitting",
    relieving_factors: "Rest and ice",
    associated_symptoms: "No locking, fever, or visible swelling",
    medications: "Ibuprofen as needed",
    allergies: "No known drug allergies",
    medical_history: "Hypertension",
    family_history: "Noncontributory",
    social_history: "Runs 15–20 miles per week",
  },
  "PT-1027": {
    full_name: "Aisha Patel",
    date_of_birth: "February 22, 1998",
    reason_for_visit: "Migraines are happening more often",
    symptom_onset: "Increased from monthly to weekly over two months",
    symptom_location: "Usually left-sided",
    symptom_quality: "Throbbing",
    severity: "8 out of 10",
    associated_symptoms: "Visual changes and nausea",
    medications: "Sumatriptan as needed",
    allergies: "No known drug allergies",
  },
  "PT-1012": {
    full_name: "Luis Ramirez",
    date_of_birth: "July 9, 1985",
    pronouns: "he/him",
    reason_for_visit: "Burning upper abdominal discomfort",
    symptom_onset: "Intermittent for two months",
    symptom_location: "Upper middle abdomen",
    symptom_quality: "Burning",
    severity: "4 out of 10",
    aggravating_factors: "Large or spicy meals",
    relieving_factors: "Antacids",
    associated_symptoms: "Sour taste; no vomiting, black stools, weight loss, or trouble swallowing",
    medications: "Calcium carbonate as needed",
    allergies: "No known drug allergies",
    medical_history: "Seasonal allergies",
    family_history: "Mother has reflux",
    social_history: "Coffee twice daily; does not smoke",
  },
};

const DEMO_CLINICIAN_RECORDS: Record<string, { notes: string; prescription: string }> = {
  "PT-1012": {
    notes: "Symptoms remain stable and meal-related without reported alarm features. Discussed dietary triggers and return precautions.",
    prescription: "Omeprazole 20 mg by mouth once daily before breakfast for 14 days.",
  },
};

async function seedDemoData(database: D1Database) {
  const statements: D1PreparedStatement[] = [];
  for (const patient of DEMO_PATIENTS) {
    statements.push(
      database
        .prepare(`INSERT OR IGNORE INTO patients (
          id, display_name, date_of_birth, pronouns, status, urgency,
          primary_concern, summary, suggested_specialty, routing_reason,
          completed_fields, total_fields, started_at, updated_at, completed_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 16, ?, ?, ?)`)
        .bind(
          patient.id,
          patient.name,
          patient.dob,
          patient.pronouns,
          patient.status,
          patient.urgency,
          patient.concern,
          patient.summary,
          patient.specialty,
          patient.routing,
          patient.completed,
          patient.updated,
          patient.updated,
          patient.status === "in_progress" ? null : patient.updated,
        ),
    );

    for (const [key, value] of Object.entries(DEMO_FIELDS[patient.id] ?? {})) {
      const definition = INTAKE_FIELD_MAP[key as IntakeFieldKey];
      statements.push(
        database
          .prepare(`INSERT OR IGNORE INTO intake_fields (
            patient_id, field_key, section, label, value, evidence, certainty, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, 'explicit', ?)`)
          .bind(
            patient.id,
            key,
            definition.section,
            definition.label,
            value,
            `Patient reported: ${value}`,
            patient.updated,
          ),
      );
    }

    const clinicianRecord = DEMO_CLINICIAN_RECORDS[patient.id];
    if (clinicianRecord) {
      statements.push(
        database
          .prepare(`INSERT OR IGNORE INTO clinician_records (
            patient_id, clinician_notes, prescription, seen_at, updated_at
          ) VALUES (?, ?, ?, ?, ?)`)
          .bind(
            patient.id,
            clinicianRecord.notes,
            clinicianRecord.prescription,
            patient.updated,
            patient.updated,
          ),
      );
    }
  }

  const transcriptSeed = [
    ["TX-1048-1", "PT-1048", "patient", "It feels like pressure in the center of my chest, mostly when I walk uphill.", "2026-08-01 09:37:00"],
    ["TX-1048-2", "PT-1048", "agent", "How long do the episodes last, and what makes them better?", "2026-08-01 09:38:00"],
    ["TX-1048-3", "PT-1048", "patient", "Usually five or ten minutes. They settle down when I rest.", "2026-08-01 09:38:30"],
    ["TX-1048-4", "PT-1048", "agent", "Is there any relevant heart history in your family?", "2026-08-01 09:39:10"],
    ["TX-1048-5", "PT-1048", "patient", "My dad had a heart attack when he was forty-nine.", "2026-08-01 09:39:30"],
    ["TX-1039-1", "PT-1039", "patient", "My right knee started aching after I increased my running mileage.", "2026-08-01 08:11:00"],
    ["TX-1039-2", "PT-1039", "agent", "What activities make it most noticeable?", "2026-08-01 08:11:22"],
    ["TX-1039-3", "PT-1039", "patient", "Stairs, running, and standing up after sitting for a while.", "2026-08-01 08:11:44"],
  ] as const;

  for (const entry of transcriptSeed) {
    statements.push(
      database
        .prepare("INSERT OR IGNORE INTO transcript_entries (id, patient_id, speaker, text, created_at) VALUES (?, ?, ?, ?, ?)")
        .bind(...entry),
    );
  }

  if (statements.length > 0) await database.batch(statements);
}

function mapPatient(row: PatientRow): Omit<
  Patient,
  "fields" | "transcript" | "clinicianNotes" | "prescription" | "seenAt"
> {
  return {
    id: row.id,
    displayName: row.display_name,
    dateOfBirth: row.date_of_birth,
    pronouns: row.pronouns,
    status: row.status,
    urgency: row.urgency,
    primaryConcern: row.primary_concern,
    summary: row.summary,
    suggestedSpecialty: row.suggested_specialty,
    routingReason: row.routing_reason,
    completedFields: row.completed_fields,
    totalFields: row.total_fields,
    version: row.version,
    startedAt: row.started_at,
    updatedAt: row.updated_at,
    completedAt: row.completed_at,
  };
}

function mapField(row: FieldRow): IntakeField {
  return {
    patientId: row.patient_id,
    fieldKey: row.field_key,
    section: row.section,
    label: row.label,
    value: row.value,
    evidence: row.evidence,
    certainty: row.certainty,
    updatedAt: row.updated_at,
  };
}

function mapTranscript(row: TranscriptRow): TranscriptEntry {
  return {
    id: row.id,
    patientId: row.patient_id,
    speaker: row.speaker,
    text: row.text,
    createdAt: row.created_at,
  };
}

export async function listPatients(): Promise<PatientListItem[]> {
  await ensureDatabase();
  const database = getD1();
  const result = await database
    .prepare(`SELECT p.*,
      (SELECT text FROM transcript_entries t
        WHERE t.patient_id = p.id
        ORDER BY t.created_at DESC, t.id DESC LIMIT 1) AS last_transcript
      FROM patients p
      ORDER BY
        CASE p.urgency WHEN 'priority' THEN 0 WHEN 'soon' THEN 1 ELSE 2 END,
        p.updated_at DESC`)
    .all<PatientRow>();

  return result.results.map((row) => ({
    ...mapPatient(row),
    lastTranscript: row.last_transcript ?? null,
  }));
}

export async function getPatient(patientId: string): Promise<Patient | null> {
  await ensureDatabase();
  const database = getD1();
  const patient = await database
    .prepare("SELECT * FROM patients WHERE id = ?")
    .bind(patientId)
    .first<PatientRow>();
  if (!patient) return null;

  const [fieldResult, transcriptResult, clinicianRecord] = await Promise.all([
    database
      .prepare("SELECT * FROM intake_fields WHERE patient_id = ? ORDER BY section, label")
      .bind(patientId)
      .all<FieldRow>(),
    database
      .prepare("SELECT * FROM transcript_entries WHERE patient_id = ? ORDER BY created_at, id")
      .bind(patientId)
      .all<TranscriptRow>(),
    database
      .prepare("SELECT * FROM clinician_records WHERE patient_id = ?")
      .bind(patientId)
      .first<ClinicianRecordRow>(),
  ]);

  return {
    ...mapPatient(patient),
    clinicianNotes: clinicianRecord?.clinician_notes ?? "",
    prescription: clinicianRecord?.prescription ?? "",
    seenAt: clinicianRecord?.seen_at ?? null,
    fields: fieldResult.results.map(mapField),
    transcript: transcriptResult.results.map(mapTranscript),
  };
}

export async function createPatient(): Promise<Patient> {
  await ensureDatabase();
  const database = getD1();
  const patientId = `PT-${crypto.randomUUID().slice(0, 8).toUpperCase()}`;
  await database
    .prepare(`INSERT INTO patients (
      id, display_name, status, urgency, primary_concern, summary,
      suggested_specialty, routing_reason, completed_fields, total_fields
    ) VALUES (?, 'New patient', 'in_progress', 'routine', 'Voice intake in progress',
      'The patient is currently completing a voice intake.', 'Primary care',
      'Awaiting a completed intake.', 0, ?)`)
    .bind(patientId, INTAKE_FIELD_DEFINITIONS.length)
    .run();

  const patient = await getPatient(patientId);
  if (!patient) throw new Error("Could not create the patient intake.");
  return patient;
}

export async function applyIntakeChanges(
  patientId: string,
  rawChanges: IntakeChange[],
): Promise<Patient> {
  await ensureDatabase();
  const database = getD1();
  const existing = await getPatient(patientId);
  if (!existing) throw new Error("Patient intake not found.");

  const existingByKey = new Map(existing.fields.map((field) => [field.fieldKey, field]));
  const validChanges = rawChanges
    .filter((change) => change.field in INTAKE_FIELD_MAP)
    .slice(0, 16);

  const statements: D1PreparedStatement[] = [];
  let displayName: string | null = null;
  let dateOfBirth: string | null = null;
  let pronouns: string | null = null;
  let primaryConcern: string | null = null;

  for (const change of validChanges) {
    const definition = INTAKE_FIELD_MAP[change.field];
    const currentValue = existingByKey.get(change.field)?.value ?? "";
    const incomingValue = String(change.value ?? "").trim().slice(0, 700);
    const nextValue =
      change.operation === "retract"
        ? ""
        : change.operation === "append" && currentValue
          ? `${currentValue}; ${incomingValue}`
          : incomingValue;
    const evidence = String(change.evidence ?? "").trim().slice(0, 500);
    const certainty = ["explicit", "uncertain", "corrected", "denied"].includes(
      change.certainty,
    )
      ? change.certainty
      : "explicit";

    statements.push(
      database
        .prepare(`INSERT INTO intake_fields (
          patient_id, field_key, section, label, value, evidence, certainty, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP)
        ON CONFLICT(patient_id, field_key) DO UPDATE SET
          value = excluded.value,
          evidence = excluded.evidence,
          certainty = excluded.certainty,
          updated_at = CURRENT_TIMESTAMP`)
        .bind(
          patientId,
          change.field,
          definition.section,
          definition.label,
          nextValue,
          evidence,
          certainty,
        ),
    );

    if (change.field === "full_name" && nextValue) displayName = nextValue;
    if (change.field === "date_of_birth") dateOfBirth = nextValue || null;
    if (change.field === "pronouns") pronouns = nextValue || null;
    if (change.field === "reason_for_visit" && nextValue) primaryConcern = nextValue;
  }

  if (statements.length > 0) await database.batch(statements);

  const completed = await database
    .prepare("SELECT COUNT(*) AS count FROM intake_fields WHERE patient_id = ? AND TRIM(value) <> ''")
    .bind(patientId)
    .first<{ count: number }>();

  await database
    .prepare(`UPDATE patients SET
      display_name = COALESCE(?, display_name),
      date_of_birth = COALESCE(?, date_of_birth),
      pronouns = COALESCE(?, pronouns),
      primary_concern = COALESCE(?, primary_concern),
      completed_fields = ?,
      version = version + 1,
      updated_at = CURRENT_TIMESTAMP
      WHERE id = ?`)
    .bind(
      displayName,
      dateOfBirth,
      pronouns,
      primaryConcern,
      completed?.count ?? 0,
      patientId,
    )
    .run();

  const patient = await getPatient(patientId);
  if (!patient) throw new Error("Patient intake not found after update.");
  return patient;
}

export async function appendTranscript(
  patientId: string,
  speaker: TranscriptEntry["speaker"],
  text: string,
  entryId = crypto.randomUUID(),
): Promise<void> {
  await ensureDatabase();
  const trimmed = text.trim().slice(0, 4000);
  if (!trimmed) return;
  const database = getD1();
  await database.batch([
    database
      .prepare("INSERT INTO transcript_entries (id, patient_id, speaker, text, created_at) VALUES (?, ?, ?, ?, ?)")
      .bind(entryId, patientId, speaker, trimmed, new Date().toISOString()),
    database
      .prepare("UPDATE patients SET updated_at = CURRENT_TIMESTAMP WHERE id = ?")
      .bind(patientId),
  ]);
}

export async function correctTranscript(
  patientId: string,
  entryId: string,
  text: string,
): Promise<boolean> {
  await ensureDatabase();
  const trimmed = text.trim().slice(0, 4000);
  if (!trimmed) return false;
  const database = getD1();
  const result = await database
    .prepare(`UPDATE transcript_entries
      SET text = ?
      WHERE id = ? AND patient_id = ? AND speaker = 'patient'`)
    .bind(trimmed, entryId, patientId)
    .run();

  if (!result.meta.changes) return false;
  await database
    .prepare("UPDATE patients SET updated_at = CURRENT_TIMESTAMP WHERE id = ?")
    .bind(patientId)
    .run();
  return true;
}

export async function completeIntake(
  patientId: string,
  summary: string,
  suggestedSpecialty: string,
  routingReason: string,
  urgency: Patient["urgency"],
): Promise<Patient> {
  await ensureDatabase();
  const database = getD1();
  const safeUrgency = ["routine", "soon", "priority"].includes(urgency)
    ? urgency
    : "routine";
  await database
    .prepare(`UPDATE patients SET
      status = 'ready',
      urgency = ?,
      summary = ?,
      suggested_specialty = ?,
      routing_reason = ?,
      completed_at = CURRENT_TIMESTAMP,
      updated_at = CURRENT_TIMESTAMP,
      version = version + 1
      WHERE id = ?`)
    .bind(
      safeUrgency,
      summary.trim().slice(0, 2400),
      suggestedSpecialty.trim().slice(0, 120),
      routingReason.trim().slice(0, 700),
      patientId,
    )
    .run();

  const patient = await getPatient(patientId);
  if (!patient) throw new Error("Patient intake not found after completion.");
  return patient;
}

function cleanClinicalText(value: string, maxLength: number) {
  return String(value ?? "").trim().slice(0, maxLength);
}

export async function saveClinicianRecord(
  patientId: string,
  clinicianNotes: string,
  prescription: string,
): Promise<Patient> {
  await ensureDatabase();
  const database = getD1();
  const existing = await database
    .prepare("SELECT id FROM patients WHERE id = ?")
    .bind(patientId)
    .first<{ id: string }>();
  if (!existing) throw new Error("Patient not found.");

  await database.batch([
    database
      .prepare(`INSERT INTO clinician_records (
        patient_id, clinician_notes, prescription, updated_at
      ) VALUES (?, ?, ?, CURRENT_TIMESTAMP)
      ON CONFLICT(patient_id) DO UPDATE SET
        clinician_notes = excluded.clinician_notes,
        prescription = excluded.prescription,
        updated_at = CURRENT_TIMESTAMP`)
      .bind(
        patientId,
        cleanClinicalText(clinicianNotes, 8000),
        cleanClinicalText(prescription, 4000),
      ),
    database
      .prepare("UPDATE patients SET version = version + 1, updated_at = CURRENT_TIMESTAMP WHERE id = ?")
      .bind(patientId),
  ]);

  const patient = await getPatient(patientId);
  if (!patient) throw new Error("Patient not found after saving the clinical record.");
  return patient;
}

export async function movePatientToSeen(
  patientId: string,
  clinicianNotes: string,
  prescription: string,
): Promise<Patient> {
  await ensureDatabase();
  const database = getD1();
  const existing = await database
    .prepare("SELECT id, status FROM patients WHERE id = ?")
    .bind(patientId)
    .first<{ id: string; status: Patient["status"] }>();
  if (!existing) throw new Error("Patient not found.");
  if (existing.status !== "ready") {
    throw new Error("Only ready patients can be moved to Seen.");
  }

  await database.batch([
    database
      .prepare(`INSERT INTO clinician_records (
        patient_id, clinician_notes, prescription, seen_at, updated_at
      ) VALUES (?, ?, ?, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
      ON CONFLICT(patient_id) DO UPDATE SET
        clinician_notes = excluded.clinician_notes,
        prescription = excluded.prescription,
        seen_at = CURRENT_TIMESTAMP,
        updated_at = CURRENT_TIMESTAMP`)
      .bind(
        patientId,
        cleanClinicalText(clinicianNotes, 8000),
        cleanClinicalText(prescription, 4000),
      ),
    database
      .prepare(`UPDATE patients SET
        status = 'reviewed',
        version = version + 1,
        updated_at = CURRENT_TIMESTAMP
        WHERE id = ?`)
      .bind(patientId),
  ]);

  const patient = await getPatient(patientId);
  if (!patient) throw new Error("Patient not found after moving it to Seen.");
  return patient;
}
