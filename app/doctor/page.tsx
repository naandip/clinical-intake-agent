import type { Metadata } from "next";
import { AppHeader } from "@/components/AppHeader";
import { DoctorWorkspace } from "@/components/DoctorWorkspace";

export const metadata: Metadata = {
  title: "Clinical queue · Nursai",
  description: "Review structured patient intakes, summaries, and source transcripts.",
};

export default function DoctorPage() {
  return (
    <main className="doctor-page">
      <AppHeader voiceEngineHost />
      <DoctorWorkspace />
    </main>
  );
}
