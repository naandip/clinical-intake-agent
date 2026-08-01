import type { Metadata } from "next";
import { PatientHeader } from "@/components/PatientHeader";
import { PatientIntake } from "@/components/PatientIntake";

export const metadata: Metadata = {
  title: "Voice intake · Ditto",
  description: "Complete your health intake through a natural voice conversation.",
};

export default function PatientPage() {
  return (
    <main className="patient-page">
      <PatientHeader />
      <PatientIntake />
    </main>
  );
}
