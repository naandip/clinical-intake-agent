"use client";

import { Activity, Clock3 } from "lucide-react";
import { useEffect, useMemo, useState } from "react";

export function PatientHeader() {
  const [now, setNow] = useState(() => new Date());

  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), 30_000);
    return () => window.clearInterval(timer);
  }, []);

  const dateTime = useMemo(() => ({
    date: new Intl.DateTimeFormat(undefined, {
      weekday: "long",
      month: "long",
      day: "numeric",
    }).format(now),
    time: new Intl.DateTimeFormat(undefined, {
      hour: "numeric",
      minute: "2-digit",
    }).format(now),
  }), [now]);

  return (
    <header className="patient-header">
      <div className="page-shell patient-header-inner">
        <div className="patient-brand" aria-label="Ditto patient intake">
          <span className="patient-brand-mark"><Activity size={20} strokeWidth={2.35} /></span>
          <span className="patient-brand-name">Ditto</span>
          <span className="patient-brand-label">Patient intake</span>
        </div>

        <div className="patient-header-meta">
          <time dateTime={now.toISOString()} suppressHydrationWarning>
            <span suppressHydrationWarning>{dateTime.date}</span>
            <strong suppressHydrationWarning><Clock3 size={15} /> {dateTime.time}</strong>
          </time>
        </div>
      </div>
    </header>
  );
}
