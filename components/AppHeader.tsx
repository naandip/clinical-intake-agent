import Link from "next/link";
import { Activity, ArrowRightLeft } from "lucide-react";
import { DoctorHeaderClock } from "@/components/DoctorHeaderClock";

export function AppHeader({ minimal = false, voiceEngineHost = false }: { minimal?: boolean; voiceEngineHost?: boolean }) {
  return (
    <header className="app-header">
      <div className="page-shell header-inner">
        <div className="header-left">
          <Link href="/doctor" className="brand" aria-label="Ditto doctor view">
            <span className="brand-mark"><Activity size={22} strokeWidth={2.4} /></span>
            <span className="brand-name">Ditto</span>
            <span className="brand-view-label">Doctor view</span>
          </Link>
          {!minimal && (
            <Link
              href="/"
              className="view-switch-link"
              aria-label="Switch to patient intake"
            >
              <ArrowRightLeft size={15} />
              <span>Switch to patient intake</span>
            </Link>
          )}
        </div>
        {!minimal && (
          <div className="header-nav" aria-label="Doctor controls">
            {voiceEngineHost && <div id="doctor-voice-engine-control" />}
            <DoctorHeaderClock />
          </div>
        )}
      </div>
    </header>
  );
}
