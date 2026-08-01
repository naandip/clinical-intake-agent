import type { Metadata } from "next";
import { PatientHeader } from "@/components/PatientHeader";
import { PatientIntake } from "@/components/PatientIntake";

export const metadata: Metadata = {
  title: "Patient intake · Ditto",
  description: "A calm, voice-first patient intake with live captions and a clear review form.",
};

export default function Home() {
  return (
    <main className="patient-page">
      <PatientHeader />
      <PatientIntake />
    </main>
  );
}
