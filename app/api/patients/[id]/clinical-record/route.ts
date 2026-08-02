import { saveClinicianRecord } from "@/db/patients";

type RouteContext = { params: Promise<{ id: string }> };

function errorMessage(error: unknown) {
  return error instanceof Error ? error.message : "Unexpected server error.";
}

export async function PATCH(request: Request, context: RouteContext) {
  try {
    const { id } = await context.params;
    const payload = (await request.json()) as {
      clinicianNotes?: unknown;
      prescription?: unknown;
    };
    if (
      typeof payload.clinicianNotes !== "string" ||
      typeof payload.prescription !== "string"
    ) {
      return Response.json(
        { error: "Clinician notes and prescription must be text." },
        { status: 400 },
      );
    }

    return Response.json({
      patient: await saveClinicianRecord(
        id,
        payload.clinicianNotes,
        payload.prescription,
      ),
    });
  } catch (error) {
    const message = errorMessage(error);
    return Response.json(
      { error: message },
      { status: message.includes("not found") ? 404 : 500 },
    );
  }
}
