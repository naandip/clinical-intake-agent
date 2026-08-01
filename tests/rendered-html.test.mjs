import assert from "node:assert/strict";
import { access, readFile } from "node:fs/promises";
import test from "node:test";

test("defines the patient-or-clinician entry point", async () => {
  const page = await readFile(new URL("../app/page.tsx", import.meta.url), "utf8");
  assert.match(page, /Choose your view · Nursai/);
  assert.match(page, /Better context before/);
  assert.match(page, /Start a voice intake/);
  assert.match(page, /Open the clinical queue/);
  assert.match(page, /href="\/patient"/);
  assert.match(page, /href="\/doctor"/);
  assert.doesNotMatch(page, /Your site is taking shape|react-loading-skeleton/);
});

test("defines both application views and keeps the OpenAI key server-side", async () => {
  const [patientPage, doctorPage, patientClient, doctorClient, tokenRoute] = await Promise.all([
    readFile(new URL("../app/patient/page.tsx", import.meta.url), "utf8"),
    readFile(new URL("../app/doctor/page.tsx", import.meta.url), "utf8"),
    readFile(new URL("../components/PatientIntake.tsx", import.meta.url), "utf8"),
    readFile(new URL("../components/DoctorWorkspace.tsx", import.meta.url), "utf8"),
    readFile(new URL("../app/api/realtime/token/route.ts", import.meta.url), "utf8"),
  ]);
  assert.match(patientPage, /PatientIntake/);
  assert.match(doctorPage, /DoctorWorkspace/);
  assert.match(patientClient, /Just talk/);
  assert.match(patientClient, /Start voice intake/);
  assert.match(patientClient, /VoiceAura/);
  assert.match(patientClient, /SmoothStreamingCaption/);
  assert.match(patientClient, /Live transcript/);
  assert.match(patientClient, /turns\.slice\(-2\)\.reverse\(\)/);
  assert.match(patientClient, /Intake complete/);
  assert.match(patientClient, /Your intake details/);
  assert.match(doctorClient, /Clinical intake workspace/);
  assert.match(doctorClient, /Patient queue/);
  assert.match(tokenRoute, /realtime\/client_secrets/);
  assert.match(tokenRoute, /gpt-realtime-2\.1/);
  assert.match(tokenRoute, /OPENAI_KEY/);

  await assert.rejects(access(new URL("../app/_sites-preview", import.meta.url)));
  const envContents = await readFile(new URL("../.gitignore", import.meta.url), "utf8");
  assert.match(envContents, /\.env\*/);
});

test("defines structured note-taking and clinician completion tools", async () => {
  const [tokenRoute, patientClient, clinicianClient] = await Promise.all([
    readFile(new URL("../app/api/realtime/token/route.ts", import.meta.url), "utf8"),
    readFile(new URL("../components/PatientIntake.tsx", import.meta.url), "utf8"),
    readFile(new URL("../components/DoctorWorkspace.tsx", import.meta.url), "utf8"),
  ]);

  assert.match(tokenRoute, /patch_intake/);
  assert.match(tokenRoute, /complete_intake/);
  assert.match(tokenRoute, /semantic_vad/);
  assert.match(tokenRoute, /eagerness: "low"/);
  assert.match(tokenRoute, /create_response: true/);
  assert.match(tokenRoute, /max_output_tokens: 900/);
  assert.match(tokenRoute, /output: \{ voice: "marin", speed: 1\.02 \}/);
  assert.doesNotMatch(tokenRoute, /silence_duration_ms/);
  assert.doesNotMatch(tokenRoute, /delay: "minimal"/);
  assert.doesNotMatch(tokenRoute, /RESPONSE_HANDOFF_DELAY_MS/);
  assert.match(patientClient, /response\.function_call_arguments\.done/);
  assert.match(patientClient, /function_call_output/);
  assert.match(clinicianClient, /Full history/);
  assert.match(clinicianClient, /Transcript/);
  assert.match(clinicianClient, /Suggested routing/);
});

test("keeps a small required intake core and enforces it before completion", async () => {
  const [intake, tokenRoute, completeRoute] = await Promise.all([
    readFile(new URL("../lib/intake.ts", import.meta.url), "utf8"),
    readFile(new URL("../app/api/realtime/token/route.ts", import.meta.url), "utf8"),
    readFile(new URL("../app/api/patients/[id]/complete/route.ts", import.meta.url), "utf8"),
  ]);

  for (const field of ["full_name", "date_of_birth", "reason_for_visit", "medications", "allergies"]) {
    assert.match(intake, new RegExp(`"${field}"`));
  }
  assert.match(tokenRoute, /Start the required core in this order: full name, date of birth, reason for visit, current medications, then allergies/);
  assert.match(tokenRoute, /first spoken question must be for their full name/);
  assert.match(tokenRoute, /remaining fields only when they are relevant/);
  assert.match(completeRoute, /getMissingRequiredIntakeFields/);
  assert.match(completeRoute, /status: 409/);
});
