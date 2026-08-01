import type { Metadata } from "next";
import { AppHeader } from "@/components/AppHeader";
import { PatientIntake } from "@/components/PatientIntake";

export const metadata: Metadata = {
  title: "Voice intake · Nursai",
  description: "Complete your health intake through a natural voice conversation.",
};

export default function PatientPage() {
  return (
    <main className="patient-page">
      <AppHeader />
      <PatientIntake />
    </main>
  );
}
