// The shell of the public legal pages (/privacy, /terms): readable without signing in, no app code.
import Link from "next/link";

export const LEGAL_CONTACT = "danielobeng42@gmail.com";
export const LEGAL_UPDATED = "4 December 2026";

export function LegalPage({ title, children }: { title: string; children: React.ReactNode }) {
  return <div className="legal">
    <header className="legal-top"><Link className="lp-wordmark" href="/">clipflow<span className="lp-dot">.</span></Link><nav><Link href="/privacy">Privacy</Link><Link href="/terms">Terms</Link></nav></header>
    <main className="legal-body">
      <h1>{title}</h1>
      <p className="legal-updated">Last updated {LEGAL_UPDATED}</p>
      {children}
      <p className="legal-contact">Questions or requests: <a href={"mailto:" + LEGAL_CONTACT}>{LEGAL_CONTACT}</a></p>
    </main>
  </div>;
}
