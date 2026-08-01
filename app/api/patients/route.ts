import { createPatient, listPatients } from "@/db/patients";

function errorMessage(error: unknown) {
  return error instanceof Error ? error.message : "Unexpected server error.";
}

export async function GET() {
  try {
    return Response.json({ patients: await listPatients() });
  } catch (error) {
    return Response.json({ error: errorMessage(error) }, { status: 500 });
  }
}

export async function POST() {
  try {
    return Response.json({ patient: await createPatient() }, { status: 201 });
  } catch (error) {
    return Response.json({ error: errorMessage(error) }, { status: 500 });
  }
}
