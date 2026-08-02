import { sql } from "drizzle-orm";
import {
  integer,
  primaryKey,
  sqliteTable,
  text,
} from "drizzle-orm/sqlite-core";

export const patients = sqliteTable("patients", {
  id: text("id").primaryKey(),
  displayName: text("display_name").notNull().default("New patient"),
  dateOfBirth: text("date_of_birth"),
  pronouns: text("pronouns"),
  status: text("status").notNull().default("in_progress"),
  urgency: text("urgency").notNull().default("routine"),
  primaryConcern: text("primary_concern").notNull().default("Intake in progress"),
  summary: text("summary").notNull().default("Voice intake is still in progress."),
  suggestedSpecialty: text("suggested_specialty").notNull().default("Primary care"),
  routingReason: text("routing_reason").notNull().default("Awaiting a completed intake."),
  completedFields: integer("completed_fields").notNull().default(0),
  totalFields: integer("total_fields").notNull().default(16),
  version: integer("version").notNull().default(1),
  startedAt: text("started_at").notNull().default(sql`CURRENT_TIMESTAMP`),
  updatedAt: text("updated_at").notNull().default(sql`CURRENT_TIMESTAMP`),
  completedAt: text("completed_at"),
});

export const intakeFields = sqliteTable(
  "intake_fields",
  {
    patientId: text("patient_id")
      .notNull()
      .references(() => patients.id, { onDelete: "cascade" }),
    fieldKey: text("field_key").notNull(),
    section: text("section").notNull(),
    label: text("label").notNull(),
    value: text("value").notNull().default(""),
    evidence: text("evidence").notNull().default(""),
    certainty: text("certainty").notNull().default("explicit"),
    updatedAt: text("updated_at").notNull().default(sql`CURRENT_TIMESTAMP`),
  },
  (table) => [primaryKey({ columns: [table.patientId, table.fieldKey] })],
);

export const transcriptEntries = sqliteTable("transcript_entries", {
  id: text("id").primaryKey(),
  patientId: text("patient_id")
    .notNull()
    .references(() => patients.id, { onDelete: "cascade" }),
  speaker: text("speaker").notNull(),
  text: text("text").notNull(),
  createdAt: text("created_at").notNull().default(sql`CURRENT_TIMESTAMP`),
});

export const clinicianRecords = sqliteTable("clinician_records", {
  patientId: text("patient_id")
    .primaryKey()
    .references(() => patients.id, { onDelete: "cascade" }),
  clinicianNotes: text("clinician_notes").notNull().default(""),
  prescription: text("prescription").notNull().default(""),
  seenAt: text("seen_at"),
  updatedAt: text("updated_at").notNull().default(sql`CURRENT_TIMESTAMP`),
});

export const appSettings = sqliteTable("app_settings", {
  key: text("key").primaryKey(),
  value: text("value").notNull(),
  updatedAt: text("updated_at").notNull().default(sql`CURRENT_TIMESTAMP`),
});
