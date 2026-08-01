import { env } from "cloudflare:workers";
import { getPatient } from "@/db/patients";
import {
  completeIntakeTool,
  intakeInstructions,
  patchIntakeTool,
} from "@/lib/realtime-intake";
import {
  getMissingRequiredIntakeFields,
  INTAKE_FIELD_MAP,
} from "@/lib/intake";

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

function realtimeSession(
  patientId: string,
  savedDetails: string,
  missingRequiredLabels: string[],
) {
  return {
    type: "realtime",
    model: INWORLD_LLM_MODEL,
    instructions: intakeInstructions(patientId, savedDetails, missingRequiredLabels),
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

    const patientId = payload.patientId.trim();
    const patient = await getPatient(patientId);
    if (!patient) {
      return jsonNoStore({ error: "Patient not found." }, { status: 404 });
    }
    const savedDetails = patient.fields
      .filter((field) => field.value.trim())
      .map((field) => `${field.label}: ${field.value}`)
      .join("; ");
    const missingRequiredLabels = getMissingRequiredIntakeFields(patient.fields)
      .map((fieldKey) => INTAKE_FIELD_MAP[fieldKey].label);

    const credentials = getInworldCredentials();
    const jwt = await mintInworldJwt(credentials);
    const iceServers = await fetchIceServers(jwt.token);

    return jsonNoStore({
      ...jwt,
      callsUrl: `${INWORLD_API_BASE}/v1/realtime/calls`,
      iceServers,
      session: realtimeSession(patientId, savedDetails, missingRequiredLabels),
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Could not create the Inworld voice session.";
    const status = message.startsWith("INWORLD_API_KEY") ? 503 : 500;
    return jsonNoStore({ error: message }, { status });
  }
}
