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

test("defines both views and keeps provider credentials server-side", async () => {
  const [
    patientPage,
    doctorPage,
    patientClient,
    doctorClient,
    openaiRoute,
    inworldRoute,
    settingsRoute,
    waitingSummaryRoute,
  ] = await Promise.all([
    readFile(new URL("../app/patient/page.tsx", import.meta.url), "utf8"),
    readFile(new URL("../app/doctor/page.tsx", import.meta.url), "utf8"),
    readFile(new URL("../components/PatientIntake.tsx", import.meta.url), "utf8"),
    readFile(new URL("../components/DoctorWorkspace.tsx", import.meta.url), "utf8"),
    readFile(new URL("../app/api/realtime/token/route.ts", import.meta.url), "utf8"),
    readFile(new URL("../app/api/inworld/session/route.ts", import.meta.url), "utf8"),
    readFile(new URL("../app/api/settings/voice-provider/route.ts", import.meta.url), "utf8"),
    readFile(new URL("../app/api/doctor/waiting-summary/route.ts", import.meta.url), "utf8"),
  ]);
  assert.match(patientPage, /PatientIntake/);
  assert.match(doctorPage, /DoctorWorkspace/);
  assert.match(patientClient, /Just talk/);
  assert.match(patientClient, /Start voice intake/);
  assert.match(patientClient, /VoiceAura/);
  assert.match(patientClient, /SmoothStreamingCaption/);
  assert.match(patientClient, /Live transcript/);
  assert.match(patientClient, /turns\.slice\(-3\)\.reverse\(\)/);
  assert.match(patientClient, /Intake complete/);
  assert.match(patientClient, /Your intake details/);
  assert.match(doctorClient, /Clinical intake workspace/);
  assert.match(doctorClient, /Patient queue/);
  assert.match(doctorClient, /Admin settings/);
  assert.match(doctorClient, /OpenAI Realtime/);
  assert.match(doctorClient, /Inworld Realtime/);
  assert.match(doctorClient, /Changes apply to new intake sessions only/);
  assert.match(doctorClient, /Queue brief/);
  assert.match(doctorClient, /Waiting room, at a glance/);
  assert.doesNotMatch(doctorClient, /Tenstorrent queue brief|Qwen3 32B/);
  assert.match(doctorClient, /\/api\/doctor\/waiting-summary/);
  assert.match(patientClient, /\/api\/settings\/voice-provider/);
  assert.match(patientClient, /\/api\/realtime\/token/);
  assert.match(patientClient, /\/api\/inworld\/session/);
  assert.match(patientClient, /session\.update/);
  assert.match(openaiRoute, /api\.openai\.com\/v1\/realtime\/client_secrets/);
  assert.match(openaiRoute, /OPENAI_KEY/);
  assert.match(inworldRoute, /auth\/v1\/tokens\/token:generate/);
  assert.match(inworldRoute, /v1\/realtime\/ice-servers/);
  assert.match(inworldRoute, /v1\/realtime\/calls/);
  assert.match(inworldRoute, /INWORLD_API_KEY/);
  assert.match(waitingSummaryRoute, /console\.tenstorrent\.com\/v1\/chat\/completions/);
  assert.match(waitingSummaryRoute, /Qwen\/Qwen3-32B/);
  assert.match(waitingSummaryRoute, /TT_KEY/);
  assert.match(waitingSummaryRoute, /status !== "reviewed"/);
  assert.match(waitingSummaryRoute, /chat_template_kwargs: \{ enable_thinking: false \}/);
  assert.match(settingsRoute, /getVoiceProviderSetting/);
  assert.match(settingsRoute, /setVoiceProviderSetting/);
  assert.doesNotMatch(`${patientClient}\n${doctorClient}`, /OPENAI_KEY|INWORLD_API_KEY|TT_KEY/);

  await assert.rejects(access(new URL("../app/_sites-preview", import.meta.url)));
  const envContents = await readFile(new URL("../.gitignore", import.meta.url), "utf8");
  assert.match(envContents, /\.env\*/);
});

test("restores the first-checkpoint OpenAI voice profile and keeps note-taking tools", async () => {
  const [sharedSession, openaiRoute, inworldRoute, patientClient, clinicianClient] = await Promise.all([
    readFile(new URL("../lib/realtime-intake.ts", import.meta.url), "utf8"),
    readFile(new URL("../app/api/realtime/token/route.ts", import.meta.url), "utf8"),
    readFile(new URL("../app/api/inworld/session/route.ts", import.meta.url), "utf8"),
    readFile(new URL("../components/PatientIntake.tsx", import.meta.url), "utf8"),
    readFile(new URL("../components/DoctorWorkspace.tsx", import.meta.url), "utf8"),
  ]);

  assert.match(sharedSession, /patch_intake/);
  assert.match(sharedSession, /complete_intake/);
  assert.match(sharedSession, /Do not repeat, paraphrase, summarize, or read back what the patient just said/);
  assert.match(sharedSession, /exactly one direct question/);
  assert.match(sharedSession, /under 12 spoken words/);
  assert.match(sharedSession, /What day in November\?/);
  assert.match(sharedSession, /Never say “I’m taking notes as we go\.”/);
  assert.match(sharedSession, /Call routine note-taking tools silently/);
  assert.match(sharedSession, /invite corrections once/);
  assert.match(openaiRoute, /gpt-realtime-2\.1/);
  assert.match(openaiRoute, /gpt-live-transcribe/);
  assert.match(openaiRoute, /Begin with a warm one-sentence welcome/);
  assert.match(openaiRoute, /ask what brings the patient in today/);
  assert.match(openaiRoute, /language: "en"/);
  assert.match(openaiRoute, /voice: "marin", speed: 1\.02/);
  assert.match(openaiRoute, /noise_reduction: \{ type: "near_field" \}/);
  assert.doesNotMatch(openaiRoute, /reasoning:|delay:|keywords:|languages:/);
  assert.match(inworldRoute, /google-ai-studio\/gemini-2\.5-flash/);
  assert.match(inworldRoute, /inworld\/inworld-stt-1/);
  assert.match(inworldRoute, /inworld-tts-2/);
  assert.match(inworldRoute, /voice: "Olivia"/);
  for (const sessionRoute of [openaiRoute, inworldRoute]) {
    assert.match(sessionRoute, /semantic_vad/);
    assert.match(sessionRoute, /eagerness: "low"/);
    assert.match(sessionRoute, /max_output_tokens: 900/);
    assert.doesNotMatch(sessionRoute, /silence_duration_ms/);
    assert.doesNotMatch(sessionRoute, /RESPONSE_HANDOFF_DELAY_MS/);
  }
  assert.match(openaiRoute, /create_response: true/);
  assert.match(inworldRoute, /create_response: true/);
  assert.doesNotMatch(patientClient, /OPENAI_RESPONSE_GRACE_MS|scheduleOpenAIResponse|clearResponseGrace/);
  assert.match(patientClient, /Begin the voice intake now with your brief welcome and first question/);
  assert.match(patientClient, /autoGainControl: true/);
  assert.match(inworldRoute, /auto_tool_response: false/);
  assert.match(patientClient, /response\.function_call_arguments\.done/);
  assert.match(patientClient, /function_call_output/);
  assert.match(clinicianClient, /Full history/);
  assert.match(clinicianClient, /Transcript/);
  assert.match(clinicianClient, /Suggested routing/);
});

test("keeps long live captions stable inside a fixed, internally scrolling stage", async () => {
  const [captionHook, caption, patientClient, styles] = await Promise.all([
    readFile(new URL("../components/useSmoothStreamingText.ts", import.meta.url), "utf8"),
    readFile(new URL("../components/SmoothStreamingCaption.tsx", import.meta.url), "utf8"),
    readFile(new URL("../components/PatientIntake.tsx", import.meta.url), "utf8"),
    readFile(new URL("../app/globals.css", import.meta.url), "utf8"),
  ]);

  assert.match(captionHook, /remaining > 120 \? 1\.55/);
  assert.doesNotMatch(captionHook, /remaining > 90 \? 5/);
  assert.match(caption, /paragraph\.scrollTop = paragraph\.scrollHeight/);
  assert.match(patientClient, /CAPTION_SETTLE_MS = 180/);
  assert.match(styles, /height: clamp\(216px, 25vh, 258px\)/);
  assert.match(styles, /\.live-transcript-turn\.is-current \{[\s\S]*height: 96px;[\s\S]*contain: layout paint;/);
  assert.match(styles, /\.live-transcript-turn\.is-current p \{[\s\S]*height: 100%;[\s\S]*max-height: none;/);
  assert.doesNotMatch(styles, /@keyframes patient-turn-settle/);
  assert.doesNotMatch(styles, /translateY\(-71px\)/);
});

test("keeps a small required intake core and enforces it before completion", async () => {
  const [intake, sharedSession, completeRoute] = await Promise.all([
    readFile(new URL("../lib/intake.ts", import.meta.url), "utf8"),
    readFile(new URL("../lib/realtime-intake.ts", import.meta.url), "utf8"),
    readFile(new URL("../app/api/patients/[id]/complete/route.ts", import.meta.url), "utf8"),
  ]);

  for (const field of ["full_name", "date_of_birth", "reason_for_visit", "medications", "allergies"]) {
    assert.match(intake, new RegExp(`"${field}"`));
  }
  assert.match(sharedSession, /Start the required core in this order: full name, date of birth, reason for visit, current medications, then allergies/);
  assert.match(sharedSession, /first spoken question must be for their full name/);
  assert.match(sharedSession, /remaining fields only when they are relevant/);
  assert.match(completeRoute, /getMissingRequiredIntakeFields/);
  assert.match(completeRoute, /status: 409/);
});

test("stores the voice provider centrally with OpenAI as the safe default", async () => {
  const [provider, settings, schema, migration] = await Promise.all([
    readFile(new URL("../lib/voice-provider.ts", import.meta.url), "utf8"),
    readFile(new URL("../db/settings.ts", import.meta.url), "utf8"),
    readFile(new URL("../db/schema.ts", import.meta.url), "utf8"),
    readFile(new URL("../drizzle/0001_dry_ogun.sql", import.meta.url), "utf8"),
  ]);

  assert.match(provider, /DEFAULT_VOICE_PROVIDER: VoiceProvider = "openai"/);
  assert.match(provider, /\["openai", "inworld"\]/);
  assert.match(settings, /voice_provider/);
  assert.match(settings, /ON CONFLICT\(key\) DO UPDATE/);
  assert.match(schema, /sqliteTable\("app_settings"/);
  assert.match(migration, /CREATE TABLE `app_settings`/);
});
