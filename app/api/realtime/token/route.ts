import { env } from "cloudflare:workers";
import { INTAKE_FIELD_KEYS } from "@/lib/intake";

const REALTIME_MODEL = "gpt-realtime-2.1";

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

export async function POST(request: Request) {
  try {
    const key = getOpenAIKey();
    if (!key) {
      return Response.json(
        { error: "OPENAI_KEY is not configured on the server." },
        { status: 503 },
      );
    }
    const payload = (await request.json()) as { patientId?: unknown };
    if (typeof payload.patientId !== "string" || !payload.patientId.trim()) {
      return Response.json({ error: "patientId is required." }, { status: 400 });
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
          max_output_tokens: 650,
          reasoning: { effort: "low" },
          tool_choice: "auto",
          tools: [patchIntakeTool, completeIntakeTool],
          audio: {
            input: {
              noise_reduction: { type: "near_field" },
              transcription: {
                model: "gpt-live-transcribe",
                languages: ["en"],
                keywords: [
                  "symptom onset",
                  "medical history",
                  "family history",
                  "medication",
                  "allergy",
                  "dosage",
                ],
                delay: "minimal",
                prompt: "Medical intake conversation. Preserve medication names, symptoms, dates, and patient corrections accurately.",
              },
              turn_detection: {
                type: "server_vad",
                threshold: 0.5,
                prefix_padding_ms: 300,
                silence_duration_ms: 200,
                create_response: false,
                interrupt_response: true,
              },
            },
            output: { voice: "marin", speed: 1 },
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
