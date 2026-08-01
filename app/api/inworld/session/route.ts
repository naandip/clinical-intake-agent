import { env } from "cloudflare:workers";
import { INTAKE_FIELD_KEYS } from "@/lib/intake";

const INWORLD_API_BASE = "https://api.inworld.ai";
const INWORLD_ENGINE_HOST = "api-engine.inworld.ai";
const INWORLD_TOKEN_METHOD = "ai.inworld.engine.WorldEngine/GenerateToken";
const INWORLD_LLM_MODEL = "google-ai-studio/gemini-2.5-flash";

type InworldCredentials = {
  key: string;
  secret: string;
};

type InworldTokenResponse = {
  token?: unknown;
  type?: unknown;
  expirationTime?: unknown;
  sessionId?: unknown;
  error?: { message?: unknown };
  message?: unknown;
};

function jsonNoStore(body: unknown, init?: ResponseInit) {
  const headers = new Headers(init?.headers);
  headers.set("Cache-Control", "no-store");
  return Response.json(body, { ...init, headers });
}

function getInworldCredentials(): InworldCredentials {
  const workerEnv = env as unknown as { INWORLD_API_KEY?: string };
  const encoded = workerEnv.INWORLD_API_KEY?.trim().replace(/^Basic\s+/i, "");
  if (!encoded) {
    throw new Error("INWORLD_API_KEY is not configured on the server.");
  }

  let decoded = "";
  try {
    decoded = atob(encoded);
  } catch {
    throw new Error("INWORLD_API_KEY must be the Base64 credential from Inworld.");
  }

  const separator = decoded.indexOf(":");
  const key = separator > 0 ? decoded.slice(0, separator) : "";
  const secret = separator > 0 ? decoded.slice(separator + 1) : "";
  if (!key || !secret) {
    throw new Error("INWORLD_API_KEY must decode to a non-empty key and secret.");
  }
  return { key, secret };
}

function inworldDateTime() {
  const [date, time] = new Date().toISOString().split("T");
  return `${date.replace(/-/g, "")}${time.replace(/:/g, "").slice(0, 6)}`;
}

function randomNonce() {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0"))
    .join("")
    .slice(1, 12);
}

async function hmacSha256(message: string, keyMaterial: Uint8Array) {
  const key = await crypto.subtle.importKey(
    "raw",
    new Uint8Array(keyMaterial).buffer,
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const signature = await crypto.subtle.sign(
    "HMAC",
    key,
    new TextEncoder().encode(message),
  );
  return new Uint8Array(signature);
}

async function createTokenAuthorization(credentials: InworldCredentials) {
  const dateTime = inworldDateTime();
  const nonce = randomNonce();
  const encoder = new TextEncoder();
  let signature = encoder.encode(`IW1${credentials.secret}`);

  for (const parameter of [
    dateTime,
    INWORLD_ENGINE_HOST,
    INWORLD_TOKEN_METHOD,
    nonce,
  ]) {
    signature = await hmacSha256(parameter, signature);
  }
  signature = await hmacSha256("iw1_request", signature);
  const signatureHex = Array.from(signature, (byte) =>
    byte.toString(16).padStart(2, "0"),
  ).join("");

  return `IW1-HMAC-SHA256 ApiKey=${credentials.key},DateTime=${dateTime},Nonce=${nonce},Signature=${signatureHex}`;
}

function upstreamMessage(result: InworldTokenResponse, fallback: string) {
  if (typeof result.error?.message === "string") return result.error.message;
  if (typeof result.message === "string") return result.message;
  return fallback;
}

async function mintInworldJwt(credentials: InworldCredentials) {
  const response = await fetch(`${INWORLD_API_BASE}/auth/v1/tokens/token:generate`, {
    method: "POST",
    headers: {
      Authorization: await createTokenAuthorization(credentials),
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ key: credentials.key, resources: [] }),
  });
  const result = (await response.json()) as InworldTokenResponse;

  if (!response.ok || typeof result.token !== "string" || !result.token) {
    throw new Error(upstreamMessage(result, "Inworld could not create a voice session token."));
  }

  return {
    token: result.token,
    expiresAt: typeof result.expirationTime === "string" ? result.expirationTime : null,
    sessionId: typeof result.sessionId === "string" ? result.sessionId : null,
  };
}

async function fetchIceServers(token: string) {
  const response = await fetch(`${INWORLD_API_BASE}/v1/realtime/ice-servers`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  const result = (await response.json()) as {
    ice_servers?: unknown;
    error?: { message?: unknown };
    message?: unknown;
  };
  if (!response.ok) {
    throw new Error(upstreamMessage(result, "Inworld could not provide WebRTC network configuration."));
  }
  return Array.isArray(result.ice_servers) ? result.ice_servers : [];
}

function intakeInstructions(patientId: string) {
  return `# Role and objective
You are Nursai, a calm voice intake assistant. Have a natural two-way conversation while maintaining a structured intake for patient record ${patientId}.

# Voice and pacing
- Begin with one warm sentence explaining that you will ask questions and take notes, then ask for the patient's full name. The first spoken question must be for their full name.
- Respond promptly. Speak in one or two short sentences and ask one focused question at a time.
- Never read the form aloud or sound like a checklist.
- If a tool call would otherwise create noticeable silence, first give a varied acknowledgement of no more than three words, such as “Got it” or “Thank you.” Do not acknowledge every turn the same way.
- The patient can interrupt or correct you at any time. Accept corrections plainly and continue.

# Intake flow
- Start the required core in this order: full name, date of birth, reason for visit, current medications, then allergies. If the patient gives one of these details early, record it and do not ask for it again. A clear “none” is a valid medications or allergies answer; record a refusal as “Patient declined” rather than inferring an answer.
- After those five core details are captured, let the main concern guide follow-up questions. Clarify onset, location, quality, severity, aggravating or relieving factors, and associated symptoms when relevant.
- Ask the remaining fields only when they are relevant to the patient's concern or likely to help the clinician.
- Before finishing, summarize the important captured facts aloud and invite corrections.

# Tools
- Call patch_intake after every patient turn that contains new, corrected, denied, or retracted information. Include every field supported by that turn and only information the patient actually gave.
- Use short clinician-friendly values. Preserve meaningful denials. Put a concise supporting paraphrase in evidence.
- Never mention tools or narrate note-taking.
- Do not call complete_intake until all five required core details have been captured. If completion is rejected with missing fields, ask for those details before trying again.
- After the patient confirms the closing summary and all required details are present, call complete_intake once with a concise clinical summary, broad specialty routing, a plain-language routing reason, and urgency. Then say the intake is ready for the care team.

# Safety
- Never diagnose, prescribe, or claim clinical certainty. Specialty routing is clinician support, not a diagnosis.
- If the patient describes a possible emergency, tell them immediately to stop the intake and contact local emergency services. Do not continue routine questioning first.`;
}

const patchIntakeTool = {
  type: "function",
  name: "patch_intake",
  description:
    "Create, update, append, or retract structured intake fields immediately after a patient provides relevant information.",
  parameters: {
    type: "object",
    additionalProperties: false,
    properties: {
      changes: {
        type: "array",
        minItems: 1,
        maxItems: 16,
        items: {
          type: "object",
          additionalProperties: false,
          properties: {
            field: { type: "string", enum: INTAKE_FIELD_KEYS },
            operation: { type: "string", enum: ["set", "append", "retract"] },
            value: { type: "string" },
            evidence: { type: "string" },
            certainty: {
              type: "string",
              enum: ["explicit", "uncertain", "corrected", "denied"],
            },
          },
          required: ["field", "operation", "value", "evidence", "certainty"],
        },
      },
    },
    required: ["changes"],
  },
};

const completeIntakeTool = {
  type: "function",
  name: "complete_intake",
  description:
    "Mark the intake ready only after full name, date of birth, reason for visit, medications, and allergies are captured, then the summary is reviewed aloud and confirmed by the patient.",
  parameters: {
    type: "object",
    additionalProperties: false,
    properties: {
      summary: {
        type: "string",
        description: "Concise clinician-facing summary emphasizing chronology, severity, relevant positives and negatives, history, medications, and allergies.",
      },
      suggested_specialty: {
        type: "string",
        description: "A broad clinician routing suggestion such as Primary care, Cardiology, Dermatology, Neurology, or Sports medicine.",
      },
      routing_reason: {
        type: "string",
        description: "Brief rationale for routing, without presenting a diagnosis.",
      },
      urgency: { type: "string", enum: ["routine", "soon", "priority"] },
    },
    required: ["summary", "suggested_specialty", "routing_reason", "urgency"],
  },
};

function realtimeSession(patientId: string) {
  return {
    type: "realtime",
    model: INWORLD_LLM_MODEL,
    instructions: intakeInstructions(patientId),
    output_modalities: ["audio", "text"],
    max_output_tokens: 900,
    tool_choice: "auto",
    tools: [patchIntakeTool, completeIntakeTool],
    audio: {
      input: {
        transcription: {
          model: "inworld/inworld-stt-1",
          language: "en",
          prompt: "Medical intake conversation. Preserve medication names, symptoms, dates, and patient corrections accurately.",
        },
        turn_detection: {
          type: "semantic_vad",
          eagerness: "low",
          create_response: true,
          interrupt_response: true,
        },
      },
      output: {
        voice: "Olivia",
        model: "inworld-tts-2",
        speed: 1,
      },
    },
    providerData: {
      auto_tool_response: false,
    },
  };
}

export async function POST(request: Request) {
  try {
    const payload = (await request.json()) as { patientId?: unknown };
    if (typeof payload.patientId !== "string" || !payload.patientId.trim()) {
      return jsonNoStore({ error: "patientId is required." }, { status: 400 });
    }

    const credentials = getInworldCredentials();
    const jwt = await mintInworldJwt(credentials);
    const iceServers = await fetchIceServers(jwt.token);

    return jsonNoStore({
      ...jwt,
      callsUrl: `${INWORLD_API_BASE}/v1/realtime/calls`,
      iceServers,
      session: realtimeSession(payload.patientId),
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Could not create the Inworld voice session.";
    const status = message.startsWith("INWORLD_API_KEY") ? 503 : 500;
    return jsonNoStore({ error: message }, { status });
  }
}
