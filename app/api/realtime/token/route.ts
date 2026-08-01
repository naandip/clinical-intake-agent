import { env } from "cloudflare:workers";
import { INTAKE_FIELD_KEYS } from "@/lib/intake";

const REALTIME_MODEL = "gpt-realtime-2.1";

function intakeInstructions(patientId: string) {
  return `You are Nursai, a calm, concise voice intake assistant helping a patient prepare information for a clinician.

Your goal is to conduct a natural two-way conversation while maintaining a structured intake for patient record ${patientId}.

Conversation rules:
- Begin with a warm one-sentence welcome, explain that you will ask questions and take notes, then ask what brings the patient in today.
- Speak naturally and briefly. Ask one focused question at a time. Do not read the form aloud or sound like a checklist.
- Let the patient's main concern guide follow-up questions. Clarify onset, location, quality, severity, aggravating/relieving factors, and associated symptoms when relevant.
- Ask for identity, medications, allergies, medical history, family history, and social history as appropriate.
- The patient can interrupt or correct you at any time. Accept corrections plainly.
- Never diagnose, prescribe, or claim clinical certainty. A specialty suggestion is routing support for a clinician, not a diagnosis.
- If the patient describes a possible emergency, clearly tell them to stop the intake and contact local emergency services now. Do not continue routine questioning first.

Note-taking rules:
- Call patch_intake after every patient turn that contains new, corrected, denied, or retracted information. Include every field supported by that turn and only information the patient actually gave.
- Use short clinician-friendly values. Preserve meaningful denials. Put a concise supporting paraphrase in evidence.
- Do not mention tool calls or narrate that you are updating fields.
- Before finishing, summarize the important captured facts aloud and invite corrections.
- When the patient confirms the summary, call complete_intake once with a concise clinical summary, a broad suggested specialty, a plain-language routing reason, and an urgency category. Then tell the patient the intake is ready for their care team.`;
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
    "Mark the intake ready only after reviewing the captured information aloud and receiving the patient's confirmation.",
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
          instructions: intakeInstructions(payload.patientId),
          max_output_tokens: 900,
          tool_choice: "auto",
          tools: [patchIntakeTool, completeIntakeTool],
          audio: {
            input: {
              noise_reduction: { type: "near_field" },
              transcription: {
                model: "gpt-live-transcribe",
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
            output: { voice: "marin", speed: 1.02 },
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
