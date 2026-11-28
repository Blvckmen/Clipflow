"use client";
// The workspace's AutoCut montages (Clips → Highlights): newest first, each waiting for the PC, being made, ready to open
// in the editor, or failed with why. Checks again every 15 seconds while one is on its way.
import { useEffect, useState } from "react";
import { Check, Loader2, PcCase, Scissors, TriangleAlert } from "lucide-react";

type Montage = { id: string; title: string; state: "queued" | "making" | "done" | "failed"; clip_id: string | null; error: string | null; created_at: string };

export function AutocutList({ onOpen, refresh = 0 }: { onOpen: (clipId: string) => void; refresh?: number }) {
  const [list, setList] = useState<Montage[] | null>(null), [tick, setTick] = useState(0);
  useEffect(() => {
    let live = true;
    fetch("/api/autocuts").then(r => (r.ok ? r.json() : { autocuts: [] }) as Promise<{ autocuts?: Montage[] }>).then(b => { if (live) setList(b.autocuts ?? []); }).catch(() => {});
    return () => { live = false; };
  }, [tick, refresh]);
  const waiting = !!list?.some(m => m.state === "queued" || m.state === "making");
  useEffect(() => {
    if (!waiting) return;
    const t = setTimeout(() => setTick(n => n + 1), 15_000);
    return () => clearTimeout(t);
  }, [waiting, list]);
  if (!list?.length) return null;
  return <section className="panel ac-list" aria-labelledby="ac-list-title">
    <h3 id="ac-list-title"><Scissors size={16} aria-hidden /> AutoCut montages</h3>
    <ul>{list.map(m => <li key={m.id}>
      <div><strong>{m.title}</strong><small className="muted">{new Date(m.created_at).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" })}</small>
        {m.state === "failed" && m.error && <small className="ac-why">{m.error}</small>}</div>
      {m.state === "done" && m.clip_id ? <button type="button" className="secondary" onClick={() => onOpen(m.clip_id as string)}><Check size={14} />Open</button>
        : m.state === "failed" ? <span className="tag amber"><TriangleAlert size={12} aria-hidden />Failed</span>
        : m.state === "making" ? <span className="tag lime"><Loader2 size={12} className="spin" aria-hidden />Making</span>
        : <span className="tag"><PcCase size={12} aria-hidden />Waiting for your PC</span>}
    </li>)}</ul>
  </section>;
}
