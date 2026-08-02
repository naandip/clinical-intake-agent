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
  assert.match(patientHeader, /Patient intake/);
  assert.match(patientHeader, /href="\/doctor"/);
  assert.match(patientHeader, /Switch to doctor view/);
  assert.ok(patientHeader.indexOf("patient-header-meta") < patientHeader.indexOf("patient-view-switch"));
  assert.ok(patientHeader.indexOf("patient-view-switch") < patientHeader.indexOf("<time"));
  assert.match(patientHeader, /Intl\.DateTimeFormat/);
  assert.match(patientHeader, /Intl\.DateTimeFormat\("en-US"/);
  assert.match(patientHeader, /America\/Los_Angeles/);
  assert.match(patientHeader, /timeZoneName: "short"/);
  assert.ok(patientHeader.indexOf("dateTime.date") < patientHeader.indexOf("dateTime.time"));
  assert.doesNotMatch(page, /Your site is taking shape|react-loading-skeleton/);
});

test("defines both application views and keeps the OpenAI key server-side", async () => {
  const [patientPage, doctorPage, patientClient, doctorClient, tokenRoute, sharedSession] = await Promise.all([
    readFile(new URL("../app/patient/page.tsx", import.meta.url), "utf8"),
    readFile(new URL("../app/doctor/page.tsx", import.meta.url), "utf8"),
    readFile(new URL("../components/PatientIntake.tsx", import.meta.url), "utf8"),
    readFile(new URL("../components/DoctorWorkspace.tsx", import.meta.url), "utf8"),
    readFile(new URL("../app/api/realtime/token/route.ts", import.meta.url), "utf8"),
    readFile(new URL("../lib/realtime-intake.ts", import.meta.url), "utf8"),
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
  assert.doesNotMatch(doctorClient, /Clinical intake workspace/);
  assert.match(doctorClient, /Patient queue/);
  assert.match(tokenRoute, /realtime\/client_secrets/);
  assert.match(tokenRoute, /gpt-realtime-2\.1/);
  assert.match(tokenRoute, /OPENAI_KEY/);
  assert.match(tokenRoute, /Format spoken numbers as digits/);
  assert.match(tokenRoute, /output_modalities: textMode \? \["text"\] : \["audio"\]/);
  assert.match(sharedSession, /ask the next specific question directly/);
  assert.match(sharedSession, /Make tool calls silently/);
  assert.match(sharedSession, /Never repeat or immediately rephrase the same question/);
  assert.match(patientClient, /response\.output_text\.delta/);
  assert.match(patientClient, /output_audio_buffer\.started/);
  assert.match(patientClient, /session\.created/);
  assert.match(patientClient, /OPENING_FALLBACK_MS/);
  assert.match(patientClient, /openingTurnRef/);
  assert.match(patientClient, /track\.enabled = false/);
  assert.match(patientClient, /releaseOpeningMicrophone/);
  assert.match(patientClient, /Say only: "Hi, I'm Ditto\. What's your full name\?"/);
  assert.match(patientClient, /Voice audio is not saved/);

  await assert.rejects(access(new URL("../app/_sites-preview", import.meta.url)));
  const envContents = await readFile(new URL("../.gitignore", import.meta.url), "utf8");
  assert.match(envContents, /\.env\*/);
});

test("defines structured note-taking and clinician completion tools", async () => {
  const [tokenRoute, sharedSession, patientClient, clinicianClient, transcriptRoute, patientStore] = await Promise.all([
    readFile(new URL("../app/api/realtime/token/route.ts", import.meta.url), "utf8"),
    readFile(new URL("../lib/realtime-intake.ts", import.meta.url), "utf8"),
    readFile(new URL("../components/PatientIntake.tsx", import.meta.url), "utf8"),
    readFile(new URL("../components/DoctorWorkspace.tsx", import.meta.url), "utf8"),
    readFile(new URL("../app/api/patients/[id]/transcript/route.ts", import.meta.url), "utf8"),
    readFile(new URL("../db/patients.ts", import.meta.url), "utf8"),
  ]);

  assert.match(sharedSession, /patch_intake/);
  assert.match(sharedSession, /complete_intake/);
  assert.match(tokenRoute, /type: "server_vad"/);
  assert.match(tokenRoute, /threshold: 0\.35/);
  assert.match(tokenRoute, /prefix_padding_ms: 600/);
  assert.match(tokenRoute, /silence_duration_ms: 1400/);
  assert.match(tokenRoute, /create_response: true/);
  assert.match(tokenRoute, /max_output_tokens: 900/);
  assert.match(tokenRoute, /output: \{ voice: "marin", speed: 1\.02 \}/);
  assert.match(tokenRoute, /delay: "high"/);
  assert.match(tokenRoute, /keywords: TRANSCRIPTION_KEYWORDS/);
  assert.doesNotMatch(tokenRoute, /RESPONSE_HANDOFF_DELAY_MS/);
  assert.match(patientClient, /response\.function_call_arguments\.done/);
  assert.match(patientClient, /function_call_output/);
  assert.match(patientClient, /COMPLETION_RESPONSE_INSTRUCTIONS/);
  assert.match(patientClient, /type === "output_audio_buffer\.stopped"/);
  assert.match(patientClient, /COMPLETION_AUDIO_FALLBACK_MS/);
  assert.match(clinicianClient, /Full history/);
  assert.match(clinicianClient, /Transcript/);
  assert.match(clinicianClient, /Suggested routing/);
  assert.match(transcriptRoute, /export async function PATCH/);
  assert.match(transcriptRoute, /correctTranscript/);
  assert.match(patientStore, /speaker = 'patient'/);
});

test("keeps a small required intake core and enforces it before completion", async () => {
  const [intake, sharedSession, completeRoute] = await Promise.all([
    readFile(new URL("../lib/intake.ts", import.meta.url), "utf8"),
    readFile(new URL("../lib/realtime-intake.ts", import.meta.url), "utf8"),
    readFile(new URL("../app/api/patients/[id]/complete/route.ts", import.meta.url), "utf8"),
  ]);

  for (const field of ["full_name", "date_of_birth", "pronouns", "reason_for_visit", "medications", "allergies"]) {
    assert.match(intake, new RegExp(`"${field}"`));
  }
  assert.match(intake, /patientLabel: "Gender"/);
  assert.match(sharedSession, /Start the required core in this order: full name, date of birth, gender, reason for visit, current medications, then allergies/);
  assert.match(sharedSession, /all six required core details/);
  assert.match(sharedSession, /Treat every saved answer as known and confirmed/);
  assert.match(sharedSession, /do not restart the questionnaire/);
  assert.match(sharedSession, /app will cue the opening turn and the first question/);
  assert.match(sharedSession, /remaining fields only when they are relevant/);
  assert.match(completeRoute, /getMissingRequiredIntakeFields/);
  assert.match(completeRoute, /status: 409/);
});

test("supports both voice engines and the compact Tenstorrent clinician brief", async () => {
  const [
    patientClient,
    doctorPage,
    doctorClient,
    inworldRoute,
    settingsRoute,
    waitingSummaryRoute,
    sharedSession,
    provider,
    settings,
    schema,
    migration,
    styles,
  ] = await Promise.all([
    readFile(new URL("../components/PatientIntake.tsx", import.meta.url), "utf8"),
    readFile(new URL("../app/doctor/page.tsx", import.meta.url), "utf8"),
    readFile(new URL("../components/DoctorWorkspace.tsx", import.meta.url), "utf8"),
    readFile(new URL("../app/api/inworld/session/route.ts", import.meta.url), "utf8"),
    readFile(new URL("../app/api/settings/voice-provider/route.ts", import.meta.url), "utf8"),
    readFile(new URL("../app/api/doctor/waiting-summary/route.ts", import.meta.url), "utf8"),
    readFile(new URL("../lib/realtime-intake.ts", import.meta.url), "utf8"),
    readFile(new URL("../lib/voice-provider.ts", import.meta.url), "utf8"),
    readFile(new URL("../db/settings.ts", import.meta.url), "utf8"),
    readFile(new URL("../db/schema.ts", import.meta.url), "utf8"),
    readFile(new URL("../drizzle/0001_dry_ogun.sql", import.meta.url), "utf8"),
    readFile(new URL("../app/globals.css", import.meta.url), "utf8"),
  ]);

  assert.match(doctorPage, /voiceEngineHost/);
  assert.match(doctorClient, /OpenAI Realtime/);
  assert.match(doctorClient, /Inworld Realtime/);
  assert.match(doctorClient, /Changes apply to new intake sessions only/);
  assert.match(doctorClient, /Queue brief/);
  assert.match(doctorClient, /Waiting room, at a glance/);
  assert.match(doctorClient, /\/api\/doctor\/waiting-summary/);
  assert.match(patientClient, /\/api\/settings\/voice-provider/);
  assert.match(patientClient, /\/api\/inworld\/session/);
  assert.match(patientClient, /session\.update/);
  assert.match(patientClient, /waitForIceGathering/);
  assert.match(patientClient, /showSubmittedNotice/);
  assert.match(patientClient, /<strong>Submitted<\/strong>/);
  assert.match(patientClient, /SUBMITTED_NOTICE_MS/);
  assert.match(inworldRoute, /auth\/v1\/tokens\/token:generate/);
  assert.match(inworldRoute, /v1\/realtime\/ice-servers/);
  assert.match(inworldRoute, /INWORLD_API_KEY/);
  assert.match(sharedSession, /all six required core details/);
  assert.match(styles, /\.submitted-notice/);
  assert.match(waitingSummaryRoute, /console\.tenstorrent\.com\/v1\/chat\/completions/);
  assert.match(waitingSummaryRoute, /Qwen\/Qwen3-32B/);
  assert.match(waitingSummaryRoute, /TT_KEY/);
  assert.match(waitingSummaryRoute, /chat_template_kwargs: \{ enable_thinking: false \}/);
  assert.match(settingsRoute, /setVoiceProviderSetting/);
  assert.match(provider, /DEFAULT_VOICE_PROVIDER: VoiceProvider = "openai"/);
  assert.match(settings, /ON CONFLICT\(key\) DO UPDATE/);
  assert.match(schema, /sqliteTable\("app_settings"/);
  assert.match(migration, /CREATE TABLE `app_settings`/);
  assert.match(styles, /height: calc\(100dvh - 194px\)/);
  assert.match(styles, /grid-template-columns: minmax\(330px, 0\.32fr\) minmax\(0, 1fr\)/);
  assert.match(styles, /-webkit-line-clamp: 1/);
  assert.doesNotMatch(`${patientClient}\n${doctorClient}`, /OPENAI_KEY|INWORLD_API_KEY|TT_KEY/);
});

test("keeps the doctor queue focused on all active, priority, and seen records", async () => {
  const [header, headerClock, doctorClient, waitingSummaryRoute, styles] = await Promise.all([
    readFile(new URL("../components/AppHeader.tsx", import.meta.url), "utf8"),
    readFile(new URL("../components/DoctorHeaderClock.tsx", import.meta.url), "utf8"),
    readFile(new URL("../components/DoctorWorkspace.tsx", import.meta.url), "utf8"),
    readFile(new URL("../app/api/doctor/waiting-summary/route.ts", import.meta.url), "utf8"),
    readFile(new URL("../app/globals.css", import.meta.url), "utf8"),
  ]);

  assert.doesNotMatch(header, /Switch view|Clinical queue/);
  assert.match(header, /Doctor view/);
  assert.match(header, /href="\/"/);
  assert.match(header, /Switch to patient intake/);
  assert.match(header, /DoctorHeaderClock/);
  assert.ok(header.indexOf("header-nav") < header.indexOf("view-switch-link"));
  assert.ok(header.indexOf("doctor-voice-engine-control") < header.indexOf("view-switch-link"));
  assert.ok(header.indexOf("view-switch-link") < header.indexOf("<DoctorHeaderClock"));
  assert.match(headerClock, /Intl\.DateTimeFormat/);
  assert.match(headerClock, /Intl\.DateTimeFormat\("en-US"/);
  assert.match(headerClock, /America\/Los_Angeles/);
  assert.match(headerClock, /timeZoneName: "short"/);
  assert.ok(headerClock.indexOf("dateTime.date") < headerClock.indexOf("dateTime.time"));
  assert.match(doctorClient, /type QueueFilter = "all" \| "priority" \| "seen"/);
  assert.match(doctorClient, /\{ id: "all", label: "All" \}/);
  assert.match(doctorClient, /useState<QueueFilter>\("all"\)/);
  assert.match(doctorClient, /item\.status === "ready"/);
  assert.doesNotMatch(doctorClient, /\{ id: "ready", label: "Ready" \}|"in_progress"|In progress/);
  assert.match(doctorClient, /aria-expanded=\{waitingBriefExpanded\}/);
  assert.match(doctorClient, /setWaitingBriefExpanded/);
  assert.match(styles, /\.waiting-room-brief\.is-expanded \.waiting-brief-summary/);
  assert.match(styles, /-webkit-line-clamp: unset/);
  assert.match(doctorClient, /displayGender\(chartPatient\.pronouns\)/);
  assert.doesNotMatch(doctorClient, /Gender: \$\{chartPatient\.pronouns\}/);
  assert.match(doctorClient, /Source note: \{sourceValue\}/);
  assert.doesNotMatch(doctorClient, /Source: “\{sourceValue\}”/);
  assert.doesNotMatch(
    doctorClient,
    /Use the transcript to inspect phrasing|Based on \{patient\.completedFields\} captured fields|Source details available|Conversation trail|Latest source context|Review soon|Routine/,
  );
  assert.match(waitingSummaryRoute, /patient\.status === "ready"/);
  assert.doesNotMatch(waitingSummaryRoute, /still in progress/);
});

test("replaces the prior charts with a complete synthetic demo dataset", async () => {
  const [patientStore, demoData] = await Promise.all([
    readFile(new URL("../db/patients.ts", import.meta.url), "utf8"),
    readFile(new URL("../db/demo-patients.ts", import.meta.url), "utf8"),
  ]);
  const patientBlock = demoData.slice(
    demoData.indexOf("export const DEMO_PATIENTS"),
    demoData.indexOf("export const DEMO_FIELDS"),
  );
  const transcriptBlock = demoData.slice(demoData.indexOf("export const DEMO_TRANSCRIPTS"));

  assert.equal((patientBlock.match(/id: "PT-/g) ?? []).length, 8);
  assert.equal((patientBlock.match(/status: "ready"/g) ?? []).length, 6);
  assert.equal((patientBlock.match(/status: "reviewed"/g) ?? []).length, 2);
  assert.ok((transcriptBlock.match(/speaker: "(?:agent|patient)"/g) ?? []).length >= 80);
  assert.match(demoData, /Nora Bennett/);
  assert.match(demoData, /Owen Carter/);
  assert.match(demoData, /DEMO_CLINICIAN_RECORDS/);
  assert.match(demoData, /pronouns: "Female"/);
  assert.match(demoData, /pronouns: "Male"/);
  assert.doesNotMatch(demoData, /pronouns: "she\/her"|pronouns: "he\/him"/);
  assert.doesNotMatch(demoData, /Maya Chen|Daniel Brooks|Aisha Patel|Luis Ramirez/);
  assert.match(patientStore, /resetDemoDatasetIfNeeded/);
  for (const table of ["clinician_records", "transcript_entries", "intake_fields", "patients"]) {
    assert.match(patientStore, new RegExp(`DELETE FROM ${table}`));
  }
  assert.doesNotMatch(patientStore, /DELETE FROM app_settings/);
  assert.match(patientStore, /demo_dataset_version/);
  assert.match(patientStore, /statements\.slice\(index, index \+ 75\)/);
});

test("persists clinician records and isolates seen patients behind the Seen tab", async () => {
  const [
    doctorClient,
    patientStore,
    intakeTypes,
    clinicalRecordRoute,
    seenRoute,
    schema,
    migration,
    styles,
  ] = await Promise.all([
    readFile(new URL("../components/DoctorWorkspace.tsx", import.meta.url), "utf8"),
    readFile(new URL("../db/patients.ts", import.meta.url), "utf8"),
    readFile(new URL("../lib/intake.ts", import.meta.url), "utf8"),
    readFile(new URL("../app/api/patients/[id]/clinical-record/route.ts", import.meta.url), "utf8"),
    readFile(new URL("../app/api/patients/[id]/seen/route.ts", import.meta.url), "utf8"),
    readFile(new URL("../db/schema.ts", import.meta.url), "utf8"),
    readFile(new URL("../drizzle/0002_ancient_robin_chapel.sql", import.meta.url), "utf8"),
    readFile(new URL("../app/globals.css", import.meta.url), "utf8"),
  ]);

  assert.match(doctorClient, /\{ id: "seen", label: "Seen" \}/);
  assert.match(doctorClient, /if \(filter === "seen"\) return item\.status === "reviewed"/);
  assert.match(doctorClient, /Clinician notes and prescription/);
  assert.match(doctorClient, /Save clinical record/);
  assert.match(doctorClient, /Move patient to Seen/);
  assert.match(doctorClient, /\/clinical-record/);
  assert.match(doctorClient, /\/seen/);
  assert.match(clinicalRecordRoute, /saveClinicianRecord/);
  assert.match(seenRoute, /movePatientToSeen/);
  assert.match(patientStore, /status = 'reviewed'/);
  assert.match(patientStore, /ON CONFLICT\(patient_id\) DO UPDATE SET/);
  assert.match(intakeTypes, /clinicianNotes: string/);
  assert.match(intakeTypes, /prescription: string/);
  assert.match(intakeTypes, /seenAt: string \| null/);
  assert.match(schema, /sqliteTable\("clinician_records"/);
  assert.match(migration, /CREATE TABLE `clinician_records`/);
  assert.match(styles, /\.clinical-record-card/);
  assert.match(styles, /\.move-to-seen/);
});

test("deletes one confirmed patient record and all of its linked clinical data", async () => {
  const [patientRoute, patientStore] = await Promise.all([
    readFile(new URL("../app/api/patients/[id]/route.ts", import.meta.url), "utf8"),
    readFile(new URL("../db/patients.ts", import.meta.url), "utf8"),
  ]);

  assert.match(patientRoute, /export async function DELETE/);
  assert.match(patientRoute, /expectedDisplayName/);
  assert.match(patientRoute, /name_mismatch/);
  assert.match(patientStore, /patient\.display_name !== expectedDisplayName\.trim\(\)/);
  for (const table of ["clinician_records", "transcript_entries", "intake_fields"]) {
    assert.match(patientStore, new RegExp(`DELETE FROM ${table} WHERE patient_id = \\?`));
  }
  assert.match(patientStore, /DELETE FROM patients WHERE id = \?/);
});
