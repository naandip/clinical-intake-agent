export const INTAKE_FIELD_DEFINITIONS = [
  { key: "full_name", label: "Full name", patientLabel: "Full name", section: "Identity" },
  { key: "date_of_birth", label: "Date of birth", patientLabel: "Date of birth", section: "Identity" },
  { key: "pronouns", label: "Gender", patientLabel: "Gender", section: "Identity" },
  { key: "reason_for_visit", label: "Reason for visit", patientLabel: "What brings you in", section: "Current concern" },
  { key: "symptom_onset", label: "Onset & duration", patientLabel: "When did it start?", section: "Current concern" },
  { key: "symptom_location", label: "Location", patientLabel: "Where you feel it", section: "Current concern" },
  { key: "symptom_quality", label: "Quality", patientLabel: "What it feels like", section: "Current concern" },
  { key: "severity", label: "Severity", patientLabel: "Pain or discomfort level", section: "Current concern" },
  { key: "aggravating_factors", label: "Makes it worse", patientLabel: "What makes it worse", section: "Current concern" },
  { key: "relieving_factors", label: "Makes it better", patientLabel: "What makes it better", section: "Current concern" },
  { key: "associated_symptoms", label: "Associated symptoms", patientLabel: "More about your symptoms", section: "Current concern" },
  { key: "medications", label: "Current medications", patientLabel: "Medicines", section: "Health history" },
  { key: "allergies", label: "Allergies", patientLabel: "Allergies", section: "Health history" },
  { key: "medical_history", label: "Medical history", patientLabel: "Health conditions", section: "Health history" },
  { key: "family_history", label: "Family history", patientLabel: "Family health history", section: "Health history" },
  { key: "social_history", label: "Social history", patientLabel: "Lifestyle & daily life", section: "Health history" },
] as const;

export type IntakeFieldKey = (typeof INTAKE_FIELD_DEFINITIONS)[number]["key"];

export const REQUIRED_INTAKE_FIELD_KEYS = [
  "full_name",
  "date_of_birth",
  "pronouns",
  "reason_for_visit",
  "medications",
  "allergies",
] as const satisfies readonly IntakeFieldKey[];

export const INTAKE_FIELD_KEYS = INTAKE_FIELD_DEFINITIONS.map(
  (field) => field.key,
) as IntakeFieldKey[];

export const INTAKE_FIELD_MAP = Object.fromEntries(
  INTAKE_FIELD_DEFINITIONS.map((field) => [field.key, field]),
) as Record<IntakeFieldKey, (typeof INTAKE_FIELD_DEFINITIONS)[number]>;

export function getMissingRequiredIntakeFields(
  fields: ReadonlyArray<Pick<IntakeField, "fieldKey" | "value">>,
) {
  const captured = new Map(fields.map((field) => [field.fieldKey, field.value.trim()]));
  return REQUIRED_INTAKE_FIELD_KEYS.filter((key) => !captured.get(key));
}

export type IntakeChange = {
  field: IntakeFieldKey;
  operation: "set" | "append" | "retract";
  value: string;
  evidence: string;
  certainty: "explicit" | "uncertain" | "corrected" | "denied";
};

export type IntakeField = {
  patientId: string;
  fieldKey: IntakeFieldKey;
  section: string;
  label: string;
  value: string;
  evidence: string;
  certainty: IntakeChange["certainty"];
  updatedAt: string;
};

export type TranscriptEntry = {
  id: string;
  patientId: string;
  speaker: "patient" | "agent";
  text: string;
  createdAt: string;
};

export type Patient = {
  id: string;
  displayName: string;
  dateOfBirth: string | null;
  pronouns: string | null;
  status: "in_progress" | "ready" | "reviewed";
  urgency: "routine" | "soon" | "priority";
  primaryConcern: string;
  summary: string;
  suggestedSpecialty: string;
  routingReason: string;
  completedFields: number;
  totalFields: number;
  version: number;
  startedAt: string;
  updatedAt: string;
  completedAt: string | null;
  clinicianNotes: string;
  prescription: string;
  seenAt: string | null;
  fields: IntakeField[];
  transcript: TranscriptEntry[];
};

export type PatientListItem = Omit<
  Patient,
  "fields" | "transcript" | "clinicianNotes" | "prescription" | "seenAt"
> & {
  lastTranscript: string | null;
};
