import type { Metadata } from "next";
import Link from "next/link";
import { LEGAL_CONTACT, LegalPage } from "../legal";

export const metadata: Metadata = { title: "Terms of use — Clipflow" };

export default function TermsPage() {
  return <LegalPage title="Terms of use">
    <p>By signing in to Clipflow you agree to these terms. If you don&apos;t agree, please don&apos;t use it.</p>

    <h2>The service</h2>
    <p>Clipflow records streams with a worker you run on your own PC, finds moments, makes clips you can edit, and posts them to accounts you connect, when you choose. It&apos;s in early access: features change, and it&apos;s provided as is, without guarantees that it finds every moment or posts on time.</p>

    <h2>Your account</h2>
    <ul>
      <li>Sign in with your own Google or Twitch account and keep it secure. You&apos;re responsible for what happens in your workspace, including what your invited clippers do there.</li>
      <li>Keep your worker&apos;s connection code private. Anyone with it can send clips to your workspace.</li>
    </ul>

    <h2>Your content and rights</h2>
    <ul>
      <li>Your clips, recordings, and reaction recordings stay yours. You let Clipflow store and process them only to run the service for you, including posting them where you tell it to.</li>
      <li>Only clip, record, and post streams you have the right to use: your own, or ones whose creator has agreed. Clipflow doesn&apos;t check this for you.</li>
      <li>Follow the rules of each platform you post to (TikTok, Instagram, YouTube, Twitch, Kick), including their rules on music and copyright.</li>
      <li>A clipper who records a reaction agrees that the workspace owner may add it to a clip and post it.</li>
    </ul>

    <h2>Not allowed</h2>
    <p>Don&apos;t use Clipflow to:</p>
    <ul>
      <li>post content that&apos;s illegal, hateful, or harassing, or that infringes someone&apos;s rights;</li>
      <li>get around a platform&apos;s limits;</li>
      <li>try to reach other people&apos;s workspaces;</li>
      <li>overload the service.</li>
    </ul>
    <p>We may suspend a workspace that does.</p>

    <h2>Ending</h2>
    <p>You can delete your workspace at any time (Settings → Account &amp; data). We may end the service or an account with notice, except for misuse. See the <Link href="/privacy">privacy policy</Link> for what happens to your data.</p>

    <h2>Liability</h2>
    <p>As far as the law allows, Clipflow isn&apos;t liable for indirect losses, missed moments, or posts a platform removes or limits.</p>

    <h2>Contact</h2>
    <p><a href={"mailto:" + LEGAL_CONTACT}>{LEGAL_CONTACT}</a></p>
  </LegalPage>;
}
