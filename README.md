# Nursai

Nursai is a voice-first patient intake prototype. A patient talks naturally with an OpenAI Realtime agent while structured notes appear on screen. The same durable record is available in a clinician workspace with triage signals, an evidence-linked history, and the full source transcript.

## Architecture

- **Voice:** browser WebRTC to `gpt-realtime-2.1`, with semantic turn detection, interruption, streaming audio, and live transcription.
- **Note-taking:** Realtime function calls invoke `patch_intake` as information is provided and `complete_intake` after the patient reviews the summary.
- **Persistence:** Cloudflare D1 stores patient records, structured intake fields, evidence, and transcript entries.
- **Security boundary:** the long-lived OpenAI key remains in the server environment. The browser receives only a short-lived Realtime client secret.

## Local development

Use Node 22.13 or newer. Add one of these names to an ignored `.env` file:

```bash
OPENAI_KEY=...
# OPENAI_API_KEY is also supported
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
