"use client";
// Settings → Team: the invite link for clippers, who is on the team, and the team rules (lib/team.mjs).
import { useCallback, useEffect, useState } from "react";
import { Copy, ExternalLink, Link2, Loader2, Trash2, Users } from "lucide-react";
import { MAX_RULE } from "../lib/team.mjs";
import { readJson } from "../lib/read-json.mjs";

type Settings = { members: { member: string; name: string; addedAt: string }[]; invite: { expiresAt: string } | null; rules: { approveAt: number | null; rejectAt: number | null } };

export function TeamSettings() {
  const [data, setData] = useState<Settings | null>(null), [link, setLink] = useState(""), [busy, setBusy] = useState(false), [message, setMessage] = useState(""), [error, setError] = useState("");
  const [rules, setRules] = useState<{ approveAt: string; rejectAt: string }>({ approveAt: "", rejectAt: "" });
  const load = useCallback(async () => {
    const r = await fetch("/api/team?view=settings", { cache: "no-store" });
    const body = await readJson<Settings & { error?: string }>(r).catch(() => null);
    if (!r.ok || !body) { setError(body?.error || "Couldn't load your team."); return; }
    setData(body); setRules({ approveAt: body.rules.approveAt ? String(body.rules.approveAt) : "", rejectAt: body.rules.rejectAt ? String(body.rules.rejectAt) : "" });
  }, []);
  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => { void load(); }, [load]);
  const post = async (payload: object) => {
    setBusy(true); setError(""); setMessage("");
    try {
      const r = await fetch("/api/team", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload) });
      const body = await readJson<{ message?: string; error?: string; link?: string }>(r);
      if (!r.ok) throw new Error(body.error);
      if (body.link) setLink(body.link);
      setMessage(body.message ?? "Saved."); await load();
    } catch (e) { setError((e as Error).message || "That didn't save."); } finally { setBusy(false); }
  };
  const copy = async () => { try { await navigator.clipboard.writeText(link); setMessage("Invite link copied."); } catch { setMessage("Select the link and copy it."); } };
  const ruleValue = (v: string) => (v ? Number(v) : null);

  return <section className="panel settings-group"><div className="group-head"><Users size={18} /><div><h2>Team</h2><p>Clippers react to clips before they&apos;re posted and can record reactions for you to add. Only you approve and post.</p></div></div><div className="group-body">
    {!data && !error && <p className="muted"><Loader2 className="spin" size={14} /> Loading…</p>}
    {data && <>
      <div className="settings-row"><div><strong>Invite link</strong><small>{data.invite ? "Works until " + new Date(data.invite.expiresAt).toLocaleDateString(undefined, { month: "short", day: "numeric" }) + ". Anyone with it can join as a clipper; they sign in with Google or Twitch." : "Make a link and send it to your clippers. It works for 7 days."}</small></div>
        <div className="connection-actions"><button type="button" className="secondary" disabled={busy} onClick={() => void post({ action: "createInvite" })}><Link2 size={14} />{data.invite ? "New link" : "Make link"}</button>{data.invite && <button type="button" className="secondary" disabled={busy} onClick={() => void post({ action: "revokeInvite" }).then(() => setLink(""))}>Turn off link</button>}</div></div>
      {link && <div className="invite-link"><input readOnly value={link} aria-label="Invite link" onFocus={e => e.target.select()} /><button type="button" className="primary" onClick={() => void copy()}><Copy size={14} />Copy</button><small>Shown once. Making a new link turns this one off.</small></div>}
      <div className="settings-row"><div><strong>Clippers ({data.members.length})</strong><small>{data.members.length ? "Removing someone keeps their reactions and takes on your clips." : "Nobody has joined yet."}</small></div>
        <a className="secondary" href="/team"><ExternalLink size={14} />See what they see</a></div>
      {data.members.length > 0 && <ul className="team-members">{data.members.map(m => <li key={m.member}><span className="avatar">{m.name.slice(0, 1).toUpperCase()}</span><div><strong>{m.name}</strong><small>Joined {new Date(m.addedAt).toLocaleDateString(undefined, { month: "short", day: "numeric" })}</small></div>
        <button type="button" className="icon-button" aria-label={"Remove " + m.name} disabled={busy} onClick={() => { if (window.confirm("Remove " + m.name + " from your team?")) void post({ action: "removeMember", member: m.member }); }}><Trash2 size={15} /></button></li>)}</ul>}
      <form className="team-rules" onSubmit={e => { e.preventDefault(); void post({ action: "rules", approveAt: ruleValue(rules.approveAt), rejectAt: ruleValue(rules.rejectAt) }); }}>
        <strong>Team rules</strong><small>For clips waiting for review only. A clip you already decided is never changed, and approved clips post as usual.</small>
        <label>Approve when<select value={rules.approveAt} onChange={e => setRules({ ...rules, approveAt: e.target.value })}><option value="">Off</option>{Array.from({ length: MAX_RULE }, (_, i) => i + 1).map(n => <option key={n} value={n}>{n} 🔥</option>)}</select></label>
        <label>Reject when<select value={rules.rejectAt} onChange={e => setRules({ ...rules, rejectAt: e.target.value })}><option value="">Off</option>{Array.from({ length: MAX_RULE }, (_, i) => i + 1).map(n => <option key={n} value={n}>{n} 👎</option>)}</select></label>
        <button type="submit" className="secondary" disabled={busy}>Save rules</button>
      </form>
    </>}
    {error && <p className="error" role="alert">{error}</p>}
    {message && <p className="settings-saved" role="status">{message}</p>}
  </div></section>;
}
