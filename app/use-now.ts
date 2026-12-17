"use client";
import { useEffect, useState } from "react";

// The current time for rendering ("today", "in the past", "a few minutes ago"): read once when the component mounts,
// then refreshed every `everyMs`, so render stays pure (no Date.now() in it) and the page still moves on while open.
// Event handlers that need the exact moment (a drop, a click) should call Date.now() themselves.
export function useNow(everyMs = 60_000) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), everyMs);
    return () => clearInterval(t);
  }, [everyMs]);
  return now;
}
