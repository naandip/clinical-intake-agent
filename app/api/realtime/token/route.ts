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

const REALTIME_MODEL = "gpt-realtime-2.1";
const TRANSCRIPTION_KEYWORDS = [
  "date of birth",
  "medication",
  "dosage",
  "milligrams",
  "allergy",
  "symptom",
  "pain scale",
];

function getOpenAIKey() {
  const workerEnv = env as unknown as {
    OPENAI_KEY?: string;
    OPENAI_API_KEY?: string;
  };
  return workerEnv.OPENAI_KEY || workerEnv.OPENAI_API_KEY;
}

async function safetyIdentifier(patientId: string) {
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(`ditto:${patientId}`),
  );
  return Array.from(new Uint8Array(digest))
    .slice(0, 16)
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
}

export async function POST(request: Request) {
  try {
    const key = getOpenAIKey();
    if (!key) {
      return Response.json(
        { error: "OPENAI_KEY is not configured on the server." },
        { status: 503 },
      );
    }
    const payload = (await request.json()) as { patientId?: unknown; mode?: unknown };
    if (typeof payload.patientId !== "string" || !payload.patientId.trim()) {
      return Response.json({ error: "patientId is required." }, { status: 400 });
    }
    const patient = await getPatient(payload.patientId);
    if (!patient) {
      return Response.json({ error: "Patient not found." }, { status: 404 });
    }
    const savedFields = patient.fields.filter((field) => field.value.trim());
    const savedDetails = savedFields
      .map((field) => `${field.label}: ${field.value}`)
      .join("; ");
    const missingRequiredLabels = getMissingRequiredIntakeFields(patient.fields)
      .map((fieldKey) => INTAKE_FIELD_MAP[fieldKey].label);
    const textMode = payload.mode === "text";

    const upstream = await fetch("https://api.openai.com/v1/realtime/client_secrets", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${key}`,
        "Content-Type": "application/json",
        "OpenAI-Safety-Identifier": await safetyIdentifier(payload.patientId),
      },
      body: JSON.stringify({
        expires_after: { anchor: "created_at", seconds: 600 },
        session: {
          type: "realtime",
          model: REALTIME_MODEL,
          instructions: intakeInstructions(payload.patientId, savedDetails, missingRequiredLabels),
          output_modalities: textMode ? ["text"] : ["audio"],
          max_output_tokens: 900,
          tool_choice: "auto",
          tools: [patchIntakeTool, completeIntakeTool],
          audio: {
            input: {
              noise_reduction: { type: "near_field" },
              transcription: {
                model: "gpt-live-transcribe",
                languages: ["en"],
                prompt: "Medical intake conversation. Preserve medication names, symptoms, dates, and patient corrections accurately. Format spoken numbers as digits for dates, ages, phone numbers, times, durations, dosages, quantities, pain scales, and measurements.",
                keywords: TRANSCRIPTION_KEYWORDS,
                delay: "high",
              },
              turn_detection: {
                type: "server_vad",
                threshold: 0.35,
                prefix_padding_ms: 600,
                silence_duration_ms: 1400,
                create_response: true,
                interrupt_response: true,
              },
            },
            output: { voice: "marin", speed: 1.02 },
          },
        },
      }),
    });

    const result = (await upstream.json()) as Record<string, unknown>;
    if (!upstream.ok) {
      const upstreamError = result.error as { message?: string } | undefined;
      return Response.json(
        { error: upstreamError?.message || "OpenAI could not create a realtime session." },
        { status: upstream.status },
      );
    }
    return Response.json(result);
  } catch (error) {
    return Response.json(
      { error: error instanceof Error ? error.message : "Could not create the voice session." },
      { status: 500 },
    );
  }
}
