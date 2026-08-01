import { env } from "cloudflare:workers";
import {
  completeIntakeTool,
  intakeInstructions,
  patchIntakeTool,
} from "@/lib/realtime-intake";

const REALTIME_MODEL = "gpt-realtime-2.1";

function jsonNoStore(body: unknown, init?: ResponseInit) {
  const headers = new Headers(init?.headers);
  headers.set("Cache-Control", "no-store");
  return Response.json(body, { ...init, headers });
}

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
    new TextEncoder().encode(`nursai:${patientId}`),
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
      return jsonNoStore(
        { error: "OPENAI_KEY is not configured on the server." },
        { status: 503 },
      );
    }

    const payload = (await request.json()) as { patientId?: unknown };
    if (typeof payload.patientId !== "string" || !payload.patientId.trim()) {
      return jsonNoStore({ error: "patientId is required." }, { status: 400 });
    }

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
          reasoning: { effort: "low" },
          instructions: intakeInstructions(payload.patientId),
          max_output_tokens: 900,
          tool_choice: "auto",
          tools: [patchIntakeTool, completeIntakeTool],
          audio: {
            input: {
              noise_reduction: { type: "near_field" },
              transcription: {
                model: "gpt-live-transcribe",
                languages: ["en"],
                delay: "medium",
                keywords: [
                  "Nursai",
                  "date of birth",
                  "medications",
                  "allergies",
                  "milligrams",
                  "symptom onset",
                ],
                prompt: "A quiet one-on-one medical intake. Preserve names, medication and dosage names, symptoms, dates, allergies, denials, and patient corrections exactly.",
              },
              turn_detection: {
                type: "semantic_vad",
                eagerness: "low",
                create_response: false,
                interrupt_response: true,
              },
            },
            output: { voice: "cedar", speed: 0.98 },
          },
        },
      }),
    });

    const result = (await upstream.json()) as Record<string, unknown>;
    if (!upstream.ok) {
      const upstreamError = result.error as { message?: string } | undefined;
      return jsonNoStore(
        { error: upstreamError?.message || "OpenAI could not create a realtime session." },
        { status: upstream.status },
      );
    }
    return jsonNoStore(result);
  } catch (error) {
    return jsonNoStore(
      { error: error instanceof Error ? error.message : "Could not create the voice session." },
      { status: 500 },
    );
  }
}
