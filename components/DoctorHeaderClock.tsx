"use client";

import { Clock3 } from "lucide-react";
import { useEffect, useMemo, useState } from "react";

const PACIFIC_TIME_ZONE = "America/Los_Angeles";

export function DoctorHeaderClock() {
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
      timeZone: PACIFIC_TIME_ZONE,
    }).format(now),
    time: new Intl.DateTimeFormat(undefined, {
      hour: "numeric",
      minute: "2-digit",
      timeZone: PACIFIC_TIME_ZONE,
      timeZoneName: "short",
    }).format(now),
  }), [now]);

  return (
    <time className="doctor-header-time" dateTime={now.toISOString()} suppressHydrationWarning>
      <span suppressHydrationWarning>{dateTime.date}</span>
      <strong suppressHydrationWarning><Clock3 size={15} /> {dateTime.time}</strong>
    </time>
  );
}
