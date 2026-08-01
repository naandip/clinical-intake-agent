import type { Metadata } from "next";
import Link from "next/link";
import {
  ArrowRight,
  ClipboardCheck,
  Headphones,
  ShieldCheck,
  Sparkles,
  Stethoscope,
  UserRound,
} from "lucide-react";
import { AppHeader } from "@/components/AppHeader";

export const metadata: Metadata = {
  title: "Choose your view · Nursai",
  description: "A voice-first patient intake and clinician review workspace.",
};

export default function Home() {
  return (
    <main className="landing-page">
      <AppHeader minimal />
      <section className="role-hero page-shell">
        <div className="role-intro">
          <span className="eyebrow"><Sparkles size={15} /> The intake that listens</span>
          <h1>Better context before<br />the visit begins.</h1>
          <p>
            Talk naturally. Nursai asks useful follow-ups, takes structured notes in real time,
            and gives clinicians a focused view of what matters.
          </p>
        </div>

        <div className="role-grid" aria-label="Choose your Nursai view">
          <Link className="role-card role-card-patient" href="/patient">
            <span className="role-icon"><UserRound size={28} /></span>
            <span className="role-kicker">For patients</span>
            <h2>Start a voice intake</h2>
            <p>Have a private, natural conversation—no typing and no long forms.</p>
            <span className="role-feature"><Headphones size={16} /> Two-way voice conversation</span>
            <span className="role-action">Enter patient view <ArrowRight size={18} /></span>
          </Link>

          <Link className="role-card role-card-doctor" href="/doctor">
            <span className="role-icon"><Stethoscope size={28} /></span>
            <span className="role-kicker">For care teams</span>
            <h2>Open the clinical queue</h2>
            <p>Move from triage signal to structured history to source transcript in seconds.</p>
            <span className="role-feature"><ClipboardCheck size={16} /> Evidence-linked patient charts</span>
            <span className="role-action">Enter clinician view <ArrowRight size={18} /></span>
          </Link>
        </div>

        <div className="trust-note">
          <ShieldCheck size={17} />
          <span>Designed to prepare information for a clinician—not to diagnose or replace medical care.</span>
        </div>
      </section>
    </main>
  );
}
