"use client";
import { SHOWN } from "../lib/shown-features.mjs";

// Settings in short categories (after the ClipFlow 2.0 Phase 14 design): a menu on the left, the chosen category on
// the right, and who each one applies to. The workspace settings still save together with the bar at the bottom, so
// switching category never loses a change.
export type SettingsTab = "clips" | "look" | "moments" | "posting" | "recordings" | "pc" | "team" | "plan" | "account";
export const SETTINGS_TABS: { id: SettingsTab; title: string; desc: string; scope: string }[] = [
  { id: "clips", title: "Clips", desc: "Length, layout and text", scope: "Workspace · every channel, unless a channel sets its own" },
  { id: "look", title: "Look & backgrounds", desc: "Split screens and layouts", scope: "Your backgrounds, and each channel's split-screen layout" },
  { id: "moments", title: "Finding moments", desc: "What makes a clip", scope: "Workspace · every channel, unless a channel sets its own" },
  { id: "posting", title: "Posting", desc: "Review, post text and alerts", scope: "Workspace · every account, unless an account sets its own" },
  { id: "recordings", title: "Recordings", desc: "Streams and highlights", scope: "Workspace" },
  { id: "pc", title: "This PC", desc: "The PC that clips, and connecting it", scope: "The worker PC connected to this workspace" },
  { id: "team", title: "Team", desc: "Clippers and reactions", scope: "Workspace · the clippers you invite" },
  { id: "plan", title: "Plan", desc: "Billing and usage", scope: "Workspace" },
  { id: "account", title: "Account & data", desc: "Sign-in, export, delete", scope: "You and this workspace" },
];

// The clip library's order, remembered in this browser only. Before this, the order was a "This device" setting
// (clipflow.device.v1, which also held "reduce motion"; the system's own reduce-motion setting covers that now), so
// that choice is carried over once. Storage can be missing (private windows, blocked site data): then it's newest first.
export type ClipOrder = "new" | "best" | "team";
const ORDER_KEY = "clipflow.clipOrder", OLD_KEY = "clipflow.device.v1";
const asOrder = (v: unknown): ClipOrder => v === "best" || (v === "team" && SHOWN.team) ? v : "new";
export function readClipOrder(): ClipOrder {
  try {
    const saved = window.localStorage.getItem(ORDER_KEY);
    if (saved) return asOrder(saved);
    const old = JSON.parse(window.localStorage.getItem(OLD_KEY) ?? "null") as { clipOrder?: unknown } | null;
    return asOrder(old?.clipOrder);
  } catch { return "new"; }
}
export function saveClipOrder(order: ClipOrder) {
  try { window.localStorage.setItem(ORDER_KEY, order); window.localStorage.removeItem(OLD_KEY); } catch { /* not kept */ }
}

// linkTwitch: Sign in with Twitch is set up here but this workspace hasn't linked an account yet (the step before
// dropping Cloudflare Access), so Account & data says so.
export function SettingsNav({ tab, onTab, tabs, linkTwitch = false }: { tab: SettingsTab; onTab: (t: SettingsTab) => void; tabs: SettingsTab[]; linkTwitch?: boolean }) {
  return <nav className="settings-menu" aria-label="Settings sections">
    {SETTINGS_TABS.filter(t => tabs.includes(t.id)).map(t => <button key={t.id} type="button" aria-current={tab === t.id ? "page" : undefined} onClick={() => onTab(t.id)}><strong>{t.title}{t.id === "account" && linkTwitch && <span className="settings-badge">Link Twitch</span>}</strong><small>{t.desc}</small></button>)}
  </nav>;
}

export function scopeOf(tab: SettingsTab) { return SETTINGS_TABS.find(t => t.id === tab)?.scope ?? ""; }

// The less-used settings of a category, folded away under "More settings" so the common choices come first. `changed`
// counts the ones not at their default, so a setting that was changed is never hidden without a hint. The body is a
// group-body too, so its rows look like the ones above.
export function MoreSettings({ changed, children }: { changed: number; children: React.ReactNode }) {
  return <details className="settings-more">
    <summary>More settings{changed > 0 && <span className="settings-changed"> · {changed} changed</span>}</summary>
    <div className="group-body settings-more-body">{children}</div>
  </details>;
}
