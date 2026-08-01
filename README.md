# Nursai

Nursai is a voice-first patient intake prototype. A patient talks naturally with an Inworld Realtime agent while structured notes appear on screen. The same durable record is available in a clinician workspace with triage signals, an evidence-linked history, and the full source transcript.

## Architecture

- **Voice:** browser WebRTC to Inworld Realtime, using Inworld STT/TTS and `google-ai-studio/gemini-2.5-flash` for the conversation, with semantic turn detection, interruption, streaming audio, and live transcription.
- **Note-taking:** Realtime function calls invoke `patch_intake` as information is provided and `complete_intake` after the patient reviews the summary.
- **Persistence:** Cloudflare D1 stores patient records, structured intake fields, evidence, and transcript entries.
- **Security boundary:** the long-lived Inworld Base64 credential remains in the server environment. The browser receives only a short-lived Inworld JWT.

## Local development

Use Node 22.13 or newer. Add the Base64 credential from the Inworld API Keys page to an ignored `.env` file:

```bash
INWORLD_API_KEY=...
```

Then run:

```bash
npm ci
npm run dev
```

Useful checks:

```bash
npm run lint
npx tsc --noEmit
npm test
```

The four seeded charts are synthetic. This prototype prepares information for clinician review; it does not diagnose, prescribe, or replace emergency care. Real clinical use would additionally require organizational access controls, consent and retention policies, audit logging, a formal security review, and the appropriate healthcare compliance agreements.
