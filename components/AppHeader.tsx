import Link from "next/link";
import { Activity } from "lucide-react";

export function AppHeader({ minimal = false, voiceEngineHost = false }: { minimal?: boolean; voiceEngineHost?: boolean }) {
  return (
    <header className="app-header">
      <div className="page-shell header-inner">
        <Link href="/" className="brand" aria-label="Ditto home">
          <span className="brand-mark"><Activity size={22} strokeWidth={2.4} /></span>
          <span>Ditto</span>
        </Link>
        {!minimal && voiceEngineHost && (
          <div className="header-nav" aria-label="Doctor controls">
            <div id="doctor-voice-engine-control" />
          </div>
        )}
      </div>
    </header>
  );
}
