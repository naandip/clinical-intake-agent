import assert from "node:assert/strict";
import { access, readFile } from "node:fs/promises";
import test from "node:test";

test("uses the patient intake as the primary entry point", async () => {
  const [page, patientHeader] = await Promise.all([
    readFile(new URL("../app/page.tsx", import.meta.url), "utf8"),
    readFile(new URL("../components/PatientHeader.tsx", import.meta.url), "utf8"),
  ]);
  assert.match(page, /Patient intake · Ditto/);
  assert.match(page, /PatientHeader/);
  assert.match(page, /PatientIntake/);
  assert.doesNotMatch(page, /Choose your view|Clinical queue|href="\/doctor"/);
  assert.doesNotMatch(patientHeader, /Secure intake/);
  assert.match(patientHeader, /Intl\.DateTimeFormat/);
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
  assert.match(patientClient, /<h1>Check in\.<\/h1>/);
  assert.match(patientClient, /Start intake/);
  assert.doesNotMatch(patientClient, /Type instead|Patient check-in|Intake questions preview/);
  assert.doesNotMatch(patientClient, /If you may be having a medical emergency/);
  assert.match(patientClient, /Voice recordings are not stored/);
  assert.doesNotMatch(patientClient, /Speech is converted to text/);
  assert.match(patientClient, /A clinician reviews your intake before making care decisions/);
  assert.match(patientClient, /Use voice/);
  assert.match(patientClient, /direction: "sendrecv"/);
  assert.doesNotMatch(patientClient, /Show.*more details/);
  assert.match(patientClient, /intake-required-star/);
  assert.doesNotMatch(patientClient, /Pause anytime|Correct anything|As relevant|If relevant|Essential/);
  assert.match(patientClient, /VoiceAura/);
  assert.match(patientClient, /SmoothStreamingCaption/);
  assert.match(patientClient, /Live captions/);
  assert.match(patientClient, /Correct transcript/);
  assert.match(patientClient, /saveTranscriptCorrection/);
  assert.match(patientClient, /turns\.slice\(-1\)\.reverse\(\)/);
  assert.match(patientClient, /IntakeChecklist/);
  assert.match(patientClient, /Fill in form/);
  assert.match(patientClient, /intake-field-editor/);
  assert.match(patientClient, /Continue intake/);
  assert.doesNotMatch(patientClient, /Continue by typing|Continue with voice/);
  assert.match(patientClient, /Submit intake/);
  assert.doesNotMatch(patientClient, /Review intake|Prepared for review/);
  assert.match(patientClient, /finishForReview/);
  assert.match(patientClient, /Select gender/);
  assert.match(patientClient, /<Pause size=\{18\}/);
  assert.match(patientClient, /<Square size=\{17\}/);
  assert.match(patientClient, /finishingIntake \? "Preparing…" : "End"/);
  assert.doesNotMatch(patientClient, /PhoneOff|Suggested routing|Nursai/);
  assert.match(patientClient, /const intakeComplete = patient\?\.status === "ready"/);
  assert.match(patientClient, /Your intake details/);
  assert.match(doctorClient, /Clinical intake workspace/);
  assert.match(doctorClient, /Patient queue/);
  assert.match(tokenRoute, /realtime\/client_secrets/);
  assert.match(tokenRoute, /gpt-realtime-2\.1/);
  assert.match(tokenRoute, /OPENAI_KEY/);
  assert.match(tokenRoute, /Format spoken numbers as digits/);
  assert.match(tokenRoute, /output_modalities: textMode \? \["text"\] : \["audio"\]/);
  assert.match(tokenRoute, /ask the next specific question directly/);
  assert.match(tokenRoute, /Make tool calls silently/);
  assert.match(patientClient, /response\.output_text\.delta/);
  assert.match(patientClient, /output_audio_buffer\.started/);
  assert.match(patientClient, /Voice audio is not saved/);

  await assert.rejects(access(new URL("../app/_sites-preview", import.meta.url)));
  const envContents = await readFile(new URL("../.gitignore", import.meta.url), "utf8");
  assert.match(envContents, /\.env\*/);
});

test("defines structured note-taking and clinician completion tools", async () => {
  const [tokenRoute, patientClient, clinicianClient, transcriptRoute, patientStore] = await Promise.all([
    readFile(new URL("../app/api/realtime/token/route.ts", import.meta.url), "utf8"),
    readFile(new URL("../components/PatientIntake.tsx", import.meta.url), "utf8"),
    readFile(new URL("../components/DoctorWorkspace.tsx", import.meta.url), "utf8"),
    readFile(new URL("../app/api/patients/[id]/transcript/route.ts", import.meta.url), "utf8"),
    readFile(new URL("../db/patients.ts", import.meta.url), "utf8"),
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
  assert.match(transcriptRoute, /export async function PATCH/);
  assert.match(transcriptRoute, /correctTranscript/);
  assert.match(patientStore, /speaker = 'patient'/);
});

test("keeps a small required intake core and enforces it before completion", async () => {
  const [intake, tokenRoute, completeRoute] = await Promise.all([
    readFile(new URL("../lib/intake.ts", import.meta.url), "utf8"),
    readFile(new URL("../app/api/realtime/token/route.ts", import.meta.url), "utf8"),
    readFile(new URL("../app/api/patients/[id]/complete/route.ts", import.meta.url), "utf8"),
  ]);

  for (const field of ["full_name", "date_of_birth", "pronouns", "reason_for_visit", "medications", "allergies"]) {
    assert.match(intake, new RegExp(`"${field}"`));
  }
  assert.match(intake, /patientLabel: "Gender"/);
  assert.match(tokenRoute, /Start the required core in this order: full name, date of birth, gender, reason for visit, current medications, then allergies/);
  assert.match(tokenRoute, /all six required core details/);
  assert.match(tokenRoute, /Treat every saved answer as known and confirmed/);
  assert.match(tokenRoute, /do not restart the questionnaire/);
  assert.match(tokenRoute, /Begin with one warm sentence, then ask for the patient's full name/);
  assert.match(tokenRoute, /remaining fields only when they are relevant/);
  assert.match(completeRoute, /getMissingRequiredIntakeFields/);
  assert.match(completeRoute, /status: 409/);
});
