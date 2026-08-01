import { appendTranscript, getPatient } from "@/db/patients";

type RouteContext = { params: Promise<{ id: string }> };

export async function POST(request: Request, context: RouteContext) {
  try {
    const { id } = await context.params;
    const payload = (await request.json()) as { speaker?: unknown; text?: unknown };
    if (payload.speaker !== "patient" && payload.speaker !== "agent") {
      return Response.json({ error: "speaker must be patient or agent." }, { status: 400 });
    }
    if (typeof payload.text !== "string" || !payload.text.trim()) {
      return Response.json({ error: "Transcript text is required." }, { status: 400 });
    }
    if (!(await getPatient(id))) {
      return Response.json({ error: "Patient not found." }, { status: 404 });
    }
    await appendTranscript(id, payload.speaker, payload.text);
    return Response.json({ ok: true }, { status: 201 });
  } catch (error) {
    return Response.json(
      { error: error instanceof Error ? error.message : "Unexpected server error." },
      { status: 500 },
    );
  }
}
