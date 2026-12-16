"use client";
// The clip gallery's streamer filter: tick one or more streamers to see only their clips. None ticked shows everyone's.
import { useEffect, useRef } from "react";

type Streamer = { id: string; name: string };

export function StreamerFilter({ streamers, value, onChange }: { streamers: Streamer[]; value: string[]; onChange: (ids: string[]) => void }) {
  const ref = useRef<HTMLDetailsElement>(null);
  // Close when clicking elsewhere or pressing Escape.
  useEffect(() => {
    const close = (e: Event) => {
      const el = ref.current;
      if (!el?.open) return;
      if (e instanceof KeyboardEvent ? e.key === "Escape" : !el.contains(e.target as Node)) el.open = false;
    };
    document.addEventListener("pointerdown", close);
    document.addEventListener("keydown", close);
    return () => { document.removeEventListener("pointerdown", close); document.removeEventListener("keydown", close); };
  }, []);
  // Forget streamers that were removed.
  const picked = value.filter(id => streamers.some(s => s.id === id));
  const label = !picked.length ? "All streamers" : picked.length === 1 ? streamers.find(s => s.id === picked[0])!.name : picked.length + " streamers";
  const toggle = (id: string, on: boolean) => onChange(on ? [...picked, id] : picked.filter(x => x !== id));
  return (
    <details ref={ref} className="multi-filter">
      <summary aria-label={"Filter clips by streamer: " + label}>{label}</summary>
      <div className="multi-filter-menu" role="group" aria-label="Streamers to show">
        <label><input type="checkbox" checked={!picked.length} onChange={() => onChange([])} /><span>All streamers</span></label>
        {streamers.map(s => <label key={s.id}><input type="checkbox" checked={picked.includes(s.id)} onChange={e => toggle(s.id, e.target.checked)} /><span>{s.name}</span></label>)}
      </div>
    </details>
  );
}
