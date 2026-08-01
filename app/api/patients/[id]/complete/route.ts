import { completeIntake } from "@/db/patients";
import type { Patient } from "@/lib/intake";

type RouteContext = { params: Promise<{ id: string }> };

export async function POST(request: Request, context: RouteContext) {
  try {
    const { id } = await context.params;
    const payload = (await request.json()) as Record<string, unknown>;
    const summary = typeof payload.summary === "string" ? payload.summary.trim() : "";
    const specialty = typeof payload.suggestedSpecialty === "string"
      ? payload.suggestedSpecialty.trim()
      : "";
    const routingReason = typeof payload.routingReason === "string"
      ? payload.routingReason.trim()
      : "";
    const urgency = ["routine", "soon", "priority"].includes(String(payload.urgency))
      ? (payload.urgency as Patient["urgency"])
      : "routine";

    if (!summary || !specialty || !routingReason) {
      return Response.json(
        { error: "Summary, suggested specialty, and routing reason are required." },
        { status: 400 },
      );
    }

    return Response.json({
      patient: await completeIntake(id, summary, specialty, routingReason, urgency),
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unexpected server error.";
    return Response.json(
      { error: message },
      { status: message.includes("not found") ? 404 : 500 },
    );
  }
}
