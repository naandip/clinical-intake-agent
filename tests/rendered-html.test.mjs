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

test("defines both application views and keeps the Inworld key server-side", async () => {
  const [patientPage, doctorPage, patientClient, doctorClient, sessionRoute] = await Promise.all([
    readFile(new URL("../app/patient/page.tsx", import.meta.url), "utf8"),
    readFile(new URL("../app/doctor/page.tsx", import.meta.url), "utf8"),
    readFile(new URL("../components/PatientIntake.tsx", import.meta.url), "utf8"),
    readFile(new URL("../components/DoctorWorkspace.tsx", import.meta.url), "utf8"),
    readFile(new URL("../app/api/inworld/session/route.ts", import.meta.url), "utf8"),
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
  assert.match(patientClient, /\/api\/inworld\/session/);
  assert.match(patientClient, /session\.update/);
  assert.match(sessionRoute, /auth\/v1\/tokens\/token:generate/);
  assert.match(sessionRoute, /v1\/realtime\/ice-servers/);
  assert.match(sessionRoute, /v1\/realtime\/calls/);
  assert.match(sessionRoute, /INWORLD_API_KEY/);
  assert.doesNotMatch(`${patientClient}\n${sessionRoute}`, /api\.openai\.com|OPENAI_KEY|gpt-realtime/);

  await assert.rejects(access(new URL("../app/_sites-preview", import.meta.url)));
  const envContents = await readFile(new URL("../.gitignore", import.meta.url), "utf8");
  assert.match(envContents, /\.env\*/);
});

test("defines structured note-taking and clinician completion tools", async () => {
  const [sessionRoute, patientClient, clinicianClient] = await Promise.all([
    readFile(new URL("../app/api/inworld/session/route.ts", import.meta.url), "utf8"),
    readFile(new URL("../components/PatientIntake.tsx", import.meta.url), "utf8"),
    readFile(new URL("../components/DoctorWorkspace.tsx", import.meta.url), "utf8"),
  ]);

  assert.match(sessionRoute, /patch_intake/);
  assert.match(sessionRoute, /complete_intake/);
  assert.match(sessionRoute, /google-ai-studio\/gemini-2\.5-flash/);
  assert.match(sessionRoute, /inworld\/inworld-stt-1/);
  assert.match(sessionRoute, /inworld-tts-2/);
  assert.match(sessionRoute, /voice: "Olivia"/);
  assert.match(sessionRoute, /semantic_vad/);
  assert.match(sessionRoute, /eagerness: "low"/);
  assert.match(sessionRoute, /create_response: true/);
  assert.match(sessionRoute, /max_output_tokens: 900/);
  assert.match(sessionRoute, /auto_tool_response: false/);
  assert.doesNotMatch(sessionRoute, /silence_duration_ms/);
  assert.doesNotMatch(sessionRoute, /delay: "minimal"/);
  assert.doesNotMatch(sessionRoute, /RESPONSE_HANDOFF_DELAY_MS/);
  assert.match(patientClient, /response\.function_call_arguments\.done/);
  assert.match(patientClient, /function_call_output/);
  assert.match(clinicianClient, /Full history/);
  assert.match(clinicianClient, /Transcript/);
  assert.match(clinicianClient, /Suggested routing/);
});

test("keeps a small required intake core and enforces it before completion", async () => {
  const [intake, sessionRoute, completeRoute] = await Promise.all([
    readFile(new URL("../lib/intake.ts", import.meta.url), "utf8"),
    readFile(new URL("../app/api/inworld/session/route.ts", import.meta.url), "utf8"),
    readFile(new URL("../app/api/patients/[id]/complete/route.ts", import.meta.url), "utf8"),
  ]);

  for (const field of ["full_name", "date_of_birth", "reason_for_visit", "medications", "allergies"]) {
    assert.match(intake, new RegExp(`"${field}"`));
  }
  assert.match(sessionRoute, /Start the required core in this order: full name, date of birth, reason for visit, current medications, then allergies/);
  assert.match(sessionRoute, /first spoken question must be for their full name/);
  assert.match(sessionRoute, /remaining fields only when they are relevant/);
  assert.match(completeRoute, /getMissingRequiredIntakeFields/);
  assert.match(completeRoute, /status: 409/);
});
