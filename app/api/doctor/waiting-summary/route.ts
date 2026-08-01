import { env } from "cloudflare:workers";
import { listPatients } from "@/db/patients";

const TENSTORRENT_COMPLETIONS_URL =
  "https://console.tenstorrent.com/v1/chat/completions";
const TENSTORRENT_MODEL = "Qwen/Qwen3-32B";
const NO_STORE_HEADERS = { "Cache-Control": "no-store" };

type TenstorrentCompletion = {
  choices?: Array<{
    message?: {
      content?: string | null;
    };
  }>;
  error?: string | { message?: string };
};

function getTenstorrentKey() {
  return (env as unknown as { TT_KEY?: string }).TT_KEY?.trim() ?? "";
}

function cleanSummary(value: string) {
  const clean = value
    .replace(/<think>[\s\S]*?<\/think>/gi, " ")
    .replace(/<\/?think>/gi, " ")
    .replace(/^\s*#{1,6}\s*/g, "")
    .replace(/\s+/g, " ")
    .trim();
  const words = clean.split(/\s+/).filter(Boolean);
  return words.length > 90 ? `${words.slice(0, 90).join(" ")}…` : clean;
}

function upstreamError(payload: TenstorrentCompletion) {
  if (typeof payload.error === "string") return payload.error;
  return payload.error?.message || "Unknown upstream error";
}

export async function POST() {
  try {
    const waitingPatients = (await listPatients()).filter(
      (patient) => patient.status !== "reviewed",
    );
    const generatedAt = new Date().toISOString();

    if (waitingPatients.length === 0) {
      return Response.json(
        {
          summary: "No patients are currently waiting for intake review.",
          patientCount: 0,
          model: TENSTORRENT_MODEL,
          generatedAt,
        },
        { headers: NO_STORE_HEADERS },
      );
    }

    const apiKey = getTenstorrentKey();
    if (!apiKey) {
      return Response.json(
        { error: "The Tenstorrent waiting-room brief is not configured." },
        { status: 503, headers: NO_STORE_HEADERS },
      );
    }

    let response: Response;
    try {
      response = await fetch(TENSTORRENT_COMPLETIONS_URL, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${apiKey}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          model: TENSTORRENT_MODEL,
          messages: [
            {
              role: "system",
              content:
                "You write a compact waiting-room operations brief for a clinician. Use 2 or 3 short sentences and no more than 75 words. Lead with priority patients, then say which intakes are ready versus still in progress, then mention lower-acuity patients. Use names and only the supplied facts. Do not diagnose, invent facts, use markdown, add a heading, or include a generic disclaimer.",
            },
            {
              role: "user",
              content: JSON.stringify({
                generatedAt,
                waitingPatients: waitingPatients.map((patient) => ({
                  id: patient.id,
                  name: patient.displayName,
                  status: patient.status,
                  urgency: patient.urgency,
                  primaryConcern: patient.primaryConcern,
                  suggestedSpecialty: patient.suggestedSpecialty,
                  capturedFields: `${patient.completedFields}/${patient.totalFields}`,
                  startedAt: patient.startedAt,
                  updatedAt: patient.updatedAt,
                })),
              }),
            },
          ],
          temperature: 0.2,
          max_tokens: 180,
          stream: false,
          chat_template_kwargs: { enable_thinking: false },
        }),
        signal: AbortSignal.timeout(20_000),
      });
    } catch (error) {
      console.error("Tenstorrent waiting-room request failed", error);
      return Response.json(
        { error: "Tenstorrent could not generate the waiting-room brief." },
        { status: 502, headers: NO_STORE_HEADERS },
      );
    }

    const rawPayload = await response.text();
    let payload: TenstorrentCompletion;
    try {
      payload = JSON.parse(rawPayload) as TenstorrentCompletion;
    } catch {
      payload = {};
    }

    if (!response.ok) {
      console.error(
        "Tenstorrent waiting-room request was rejected",
        response.status,
        upstreamError(payload),
      );
      return Response.json(
        { error: "Tenstorrent could not generate the waiting-room brief." },
        { status: 502, headers: NO_STORE_HEADERS },
      );
    }

    const summary = cleanSummary(payload.choices?.[0]?.message?.content ?? "");
    if (!summary) {
      return Response.json(
        { error: "Tenstorrent returned an empty waiting-room brief." },
        { status: 502, headers: NO_STORE_HEADERS },
      );
    }

    return Response.json(
      {
        summary,
        patientCount: waitingPatients.length,
        model: TENSTORRENT_MODEL,
        generatedAt,
      },
      { headers: NO_STORE_HEADERS },
    );
  } catch (error) {
    console.error("Waiting-room brief failed", error);
    return Response.json(
      { error: "The waiting-room brief could not be generated." },
      { status: 500, headers: NO_STORE_HEADERS },
    );
  }
}
