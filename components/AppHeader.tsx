import Link from "next/link";
import { Activity, ArrowLeft, Stethoscope } from "lucide-react";

export function AppHeader({ minimal = false, voiceEngineHost = false }: { minimal?: boolean; voiceEngineHost?: boolean }) {
  return (
    <header className="app-header">
      <div className="page-shell header-inner">
        <Link href="/" className="brand" aria-label="Nursai home">
          <span className="brand-mark"><Activity size={22} strokeWidth={2.4} /></span>
          <span>Nursai</span>
          <span className="brand-beta">pilot</span>
        </Link>
        {!minimal && (
          <nav className="header-nav" aria-label="Application views">
            <Link href="/" className="header-link"><ArrowLeft size={15} /> Switch view</Link>
            <Link href="/doctor" className="header-link"><Stethoscope size={15} /> Clinical queue</Link>
            {voiceEngineHost && <div id="doctor-voice-engine-control" />}
          </nav>
        )}
      </div>
    </header>
  );
}
