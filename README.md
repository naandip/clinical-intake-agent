# Nursai

Nursai is a voice-first patient intake prototype. A patient talks naturally with a realtime voice agent while structured notes appear on screen. The same durable record is available in a clinician workspace with triage signals, an evidence-linked history, the full source transcript, and admin voice-provider settings.

## Architecture

- **Voice:** browser WebRTC to OpenAI Realtime (`gpt-realtime-2.1`) by default, with semantic turn detection, interruption, streaming audio, and live transcription. Inworld Realtime remains available as an optional provider.
- **Note-taking:** Realtime function calls invoke `patch_intake` as information is provided and `complete_intake` after the patient reviews the summary.
- **Persistence:** Cloudflare D1 stores patient records, structured intake fields, evidence, transcript entries, and the active voice-provider setting.
- **Waiting-room brief:** the clinician workspace sends a minimal snapshot of non-reviewed patients from the server to Tenstorrent's OpenAI-compatible completions API. `Qwen/Qwen3-32B` returns a short queue summary with reasoning mode disabled.
- **Admin control:** the clinician workspace can switch between OpenAI and Inworld. The change applies to newly started intakes and never changes an active call mid-session.
- **Security boundary:** long-lived OpenAI, Inworld, and Tenstorrent credentials remain in the server environment. The browser receives only a short-lived OpenAI client secret or Inworld JWT; Tenstorrent requests are made only by the waiting-summary route.

## Local development

Use Node 22.13 or newer. Add the OpenAI key, the Tenstorrent Console key used for the clinician brief, and—if you plan to test the optional voice provider—the Base64 credential from the Inworld API Keys page to an ignored `.env` file:

```bash
OPENAI_KEY=...
INWORLD_API_KEY=... # optional unless Inworld is selected
TT_KEY=... # Tenstorrent Console key beginning with sk-tt-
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
