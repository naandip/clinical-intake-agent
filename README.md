# Ditto

Ditto is a voice-first patient intake prototype. A patient talks naturally with a realtime voice agent while structured notes appear on screen. The same durable record is available in a clinician workspace with triage signals, an evidence-linked history, the full source transcript, clinician notes and prescription fields, a compact queue brief, and admin voice-provider settings.

## Architecture

- **Voice:** browser WebRTC to OpenAI Realtime (`gpt-realtime-2.1`) by default, with Inworld Realtime available as an optional provider.
- **Note-taking:** Realtime function calls invoke `patch_intake` as information is provided and `complete_intake` after the patient reviews the summary.
- **Persistence:** Cloudflare D1 stores patient records, structured intake fields, evidence, transcript entries, clinician records, Seen timestamps, and the active voice-provider setting.
- **Clinician workflow:** completed intakes stay in Ready or Priority until a clinician deliberately moves them to the separate Seen records tab.
- **Waiting-room brief:** Tenstorrent's OpenAI-compatible completions API turns the ready queue into a short clinician brief using `Qwen/Qwen3-32B` with reasoning mode disabled.
- **Admin control:** the clinical view can switch new voice sessions between OpenAI and Inworld without interrupting an active call.
- **Security boundary:** long-lived OpenAI, Inworld, and Tenstorrent credentials stay server-side. The browser receives only a short-lived OpenAI client secret or Inworld JWT.

## Local development

Use Node 22.13 or newer. Add the service credentials to an ignored `.env` file:

```bash
OPENAI_KEY=...
INWORLD_API_KEY=... # optional unless Inworld is selected
TT_KEY=... # Tenstorrent Console key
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
