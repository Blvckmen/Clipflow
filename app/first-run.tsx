"use client";
// Home for a brand-new workspace (no clips and no posts yet, setup not finished): the steps to a first clip, with the
// next one picked out, in place of a dashboard full of zeros. The steps come from the workspace's own state
// (app/workspace.tsx setupSteps), so each one ticks itself off once it's done.
import { Check, ChevronRight } from "lucide-react";

export type SetupStep = { done: boolean; title: string; detail: string; action: string; run: () => void; optional?: boolean };

export function FirstRun({ name, steps }: { name: string | null; steps: readonly SetupStep[] }) {
  const needed = steps.filter(s => !s.optional), extra = steps.filter(s => s.optional);
  const doneCount = needed.filter(s => s.done).length, next = needed.find(s => !s.done);
  const first = name?.trim().split(/\s+/)[0];
  return <section className="first-run" aria-labelledby="first-run-title">
    <p className="lp-kicker">Getting started</p>
    <h1 id="first-run-title">{first ? <>Welcome, <em>{first}</em>.</> : "Welcome."}</h1>
    <p className="first-run-lead">{needed.length} steps to your first clip. Each one ticks itself off once it&apos;s done.</p>
    <div className="first-run-progress" role="progressbar" aria-valuemin={0} aria-valuemax={needed.length} aria-valuenow={doneCount} aria-label="Setup progress">
      <span style={{ width: (doneCount / needed.length) * 100 + "%" }} />
    </div>
    <small className="muted">{doneCount} of {needed.length} done</small>
    <ol className="first-run-steps">
      {needed.map((s, i) => <li key={s.title} className={s.done ? "done" : s === next ? "next" : ""} aria-current={s === next ? "step" : undefined}>
        <span className="step-mark">{s.done ? <Check size={14} aria-label="Done" /> : i + 1}</span>
        <div><b>{s.title}</b><small>{s.detail}</small></div>
        {!s.done && (s === next
          ? <button type="button" className="primary" onClick={s.run}>{s.action}</button>
          : <button type="button" className="text-button" onClick={s.run}>{s.action}<ChevronRight size={14} aria-hidden /></button>)}
      </li>)}
    </ol>
    {extra.map(s => <div key={s.title} className={"first-run-extra" + (s.done ? " done" : "")}>
      <div><b>{s.title}{s.done ? <Check size={14} aria-label="Done" /> : <span className="muted"> · optional</span>}</b><small>{s.detail}</small></div>
      {!s.done && <button type="button" className="secondary" onClick={s.run}>{s.action}</button>}
    </div>)}
  </section>;
}
