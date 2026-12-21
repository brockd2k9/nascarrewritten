"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";

/** Re-reads the page while a simulation is queued or running (progress, completion). */
export function AutoRefresh({ everyMs = 2000 }: { everyMs?: number }) {
  const router = useRouter();
  useEffect(() => {
    const t = setInterval(() => router.refresh(), everyMs);
    return () => clearInterval(t);
  }, [router, everyMs]);
  return <p className="text-xs text-ink-3">This page refreshes itself while the simulation is queued or running.</p>;
}
