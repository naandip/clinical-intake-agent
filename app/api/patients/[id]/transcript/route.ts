import { appendTranscript, correctTranscript, getPatient } from "@/db/patients";

type RouteContext = { params: Promise<{ id: string }> };

export async function POST(request: Request, context: RouteContext) {
  try {
    const { id } = await context.params;
    const payload = (await request.json()) as { entryId?: unknown; speaker?: unknown; text?: unknown };
    if (payload.speaker !== "patient" && payload.speaker !== "agent") {
      return Response.json({ error: "speaker must be patient or agent." }, { status: 400 });
    }
    if (typeof payload.text !== "string" || !payload.text.trim()) {
      return Response.json({ error: "Transcript text is required." }, { status: 400 });
    }
    if (!(await getPatient(id))) {
      return Response.json({ error: "Patient not found." }, { status: 404 });
    }
    const entryId = typeof payload.entryId === "string" && payload.entryId.trim()
      ? payload.entryId.trim().slice(0, 200)
      : crypto.randomUUID();
    await appendTranscript(id, payload.speaker, payload.text, entryId);
    return Response.json({ ok: true }, { status: 201 });
  } catch (error) {
    return Response.json(
      { error: error instanceof Error ? error.message : "Unexpected server error." },
      { status: 500 },
    );
  }
}

export async function PATCH(request: Request, context: RouteContext) {
  try {
    const { id } = await context.params;
    const payload = (await request.json()) as { entryId?: unknown; text?: unknown };
    if (typeof payload.entryId !== "string" || !payload.entryId.trim()) {
      return Response.json({ error: "Transcript entry is required." }, { status: 400 });
    }
    if (typeof payload.text !== "string" || !payload.text.trim()) {
      return Response.json({ error: "Transcript text is required." }, { status: 400 });
    }
    if (!(await getPatient(id))) {
      return Response.json({ error: "Patient not found." }, { status: 404 });
    }
    const corrected = await correctTranscript(id, payload.entryId, payload.text);
    if (!corrected) {
      return Response.json({ error: "Transcript entry not found." }, { status: 404 });
    }
    return Response.json({ ok: true, text: payload.text.trim().slice(0, 4000) });
  } catch (error) {
    return Response.json(
      { error: error instanceof Error ? error.message : "Unexpected server error." },
      { status: 500 },
    );
  }
}
