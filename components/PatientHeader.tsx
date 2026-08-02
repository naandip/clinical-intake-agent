"use client";

import Link from "next/link";
import { Activity, ArrowRightLeft, Clock3 } from "lucide-react";
import { useEffect, useMemo, useState } from "react";

const PACIFIC_TIME_ZONE = "America/Los_Angeles";

export function PatientHeader() {
  const [now, setNow] = useState(() => new Date());

  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), 30_000);
    return () => window.clearInterval(timer);
  }, []);

  const dateTime = useMemo(() => ({
    date: new Intl.DateTimeFormat("en-US", {
      weekday: "long",
      month: "long",
      day: "numeric",
      timeZone: PACIFIC_TIME_ZONE,
    }).format(now),
    time: new Intl.DateTimeFormat("en-US", {
      hour: "numeric",
      minute: "2-digit",
      timeZone: PACIFIC_TIME_ZONE,
      timeZoneName: "short",
    }).format(now),
  }), [now]);

  return (
    <header className="patient-header">
      <div className="page-shell patient-header-inner">
        <div className="patient-header-left">
          <div className="patient-brand" aria-label="Ditto patient intake">
            <span className="patient-brand-mark"><Activity size={20} strokeWidth={2.35} /></span>
            <span className="patient-brand-name">Ditto</span>
            <span className="patient-brand-label">Patient intake</span>
          </div>
        </div>

        <div className="patient-header-meta">
          <Link
            href="/doctor"
            className="view-switch-link patient-view-switch"
            aria-label="Switch to doctor view"
          >
            <ArrowRightLeft size={15} />
            <span>Switch to doctor view</span>
          </Link>
          <time dateTime={now.toISOString()} suppressHydrationWarning>
            <span suppressHydrationWarning>{dateTime.date}</span>
            <strong suppressHydrationWarning><Clock3 size={15} /> {dateTime.time}</strong>
          </time>
        </div>
      </div>
    </header>
  );
}
