import { applyIntakeChanges, getPatient } from "@/db/patients";
import { INTAKE_FIELD_MAP, type IntakeChange } from "@/lib/intake";

type RouteContext = { params: Promise<{ id: string }> };

function errorMessage(error: unknown) {
  return error instanceof Error ? error.message : "Unexpected server error.";
}

export async function GET(_request: Request, context: RouteContext) {
  try {
    const { id } = await context.params;
    const patient = await getPatient(id);
    if (!patient) {
      return Response.json({ error: "Patient not found." }, { status: 404 });
    }
    return Response.json({ patient });
  } catch (error) {
    return Response.json({ error: errorMessage(error) }, { status: 500 });
  }
}

export async function PATCH(request: Request, context: RouteContext) {
  try {
    const { id } = await context.params;
    const payload = (await request.json()) as { changes?: unknown };
    if (!Array.isArray(payload.changes) || payload.changes.length === 0) {
      return Response.json({ error: "At least one intake change is required." }, { status: 400 });
    }

    const changes = payload.changes
      .filter((change): change is Record<string, unknown> => Boolean(change) && typeof change === "object")
      .filter((change) => typeof change.field === "string" && change.field in INTAKE_FIELD_MAP)
      .map((change) => ({
        field: change.field,
        operation: ["set", "append", "retract"].includes(String(change.operation))
          ? change.operation
          : "set",
        value: typeof change.value === "string" ? change.value : "",
        evidence: typeof change.evidence === "string" ? change.evidence : "",
        certainty: ["explicit", "uncertain", "corrected", "denied"].includes(String(change.certainty))
          ? change.certainty
          : "explicit",
      })) as IntakeChange[];

    if (changes.length === 0) {
      return Response.json({ error: "No recognized intake fields were supplied." }, { status: 400 });
    }

    return Response.json({ patient: await applyIntakeChanges(id, changes) });
  } catch (error) {
    const message = errorMessage(error);
    return Response.json(
      { error: message },
      { status: message.includes("not found") ? 404 : 500 },
    );
  }
}
