import type { Metadata } from "next";
import { LEGAL_CONTACT, LegalPage } from "../legal";

export const metadata: Metadata = { title: "Privacy policy — Clipflow" };

// What Clipflow keeps, why, who else sees it, how long, and how to get it or delete it. Keep it true to the code:
// lib/account-data.ts (export and delete), lib/team.mjs (team review), the deploy's providers.
export default function PrivacyPage() {
  return <LegalPage title="Privacy policy">
    <p>Clipflow turns live streams and recordings into short clips. This page explains what it keeps about you and what it does with it. In short: your workspace is private to you and the people you invite, nothing is sold, and you can download or delete everything at any time.</p>

    <h2>What we keep</h2>
    <ul>
      <li><b>Your sign-in.</b> When you sign in with Google or Twitch we receive your account ID, name, and email address (Twitch also gives your username). We don&apos;t receive or keep your password, and we don&apos;t keep the Google or Twitch access token after signing you in.</li>
      <li><b>Your workspace.</b> The channels you add, your settings, and the clips, edits, transcripts, thumbnails, recordings, and highlight videos made from your streams or uploads.</li>
      <li><b>Connected accounts.</b> If you connect TikTok, Instagram, or YouTube to post clips, we keep what&apos;s needed to post for you. Any access token is stored encrypted. Discord alert links are stored encrypted too.</li>
      <li><b>Team review.</b> If you invite clippers, or join someone&apos;s team, we keep your name as shown to the team, your reactions and notes on clips, and any reaction recordings you make. A reaction recording can include your camera and voice.</li>
      <li><b>The worker on your PC.</b> The worker records streams and makes clips on your own computer. It sends the dashboard the clips, their source footage, and status reports (what it&apos;s doing, and your PC&apos;s cores and memory).</li>
      <li><b>Which dashboard pages you open.</b> A count per page per day, at most one for each browser tab (for example, Library opened in 3 sessions on a Monday), so we can see which parts of Clipflow get used and improve those. Nothing about what&apos;s on the page, and nothing outside Clipflow.</li>
      <li><b>When your channels were live.</b> The times your PC saw each channel you added go live and go offline, and whether it was recording then, so Recordings can show how much of each stream was captured. Kept 35 days.</li>
      <li><b>One cookie.</b> A sign-in cookie keeps you signed in for up to 30 days. Only a hash of it is stored on our side. There are no advertising or tracking cookies.</li>
    </ul>

    <h2>How it&apos;s used</h2>
    <p>Only to run Clipflow for you:</p>
    <ul>
      <li>finding moments;</li>
      <li>making, editing, and storing clips;</li>
      <li>writing post captions from transcripts;</li>
      <li>posting where and when you choose;</li>
      <li>showing your team the clips you share with them;</li>
      <li>deciding what to improve, from which pages get opened.</li>
    </ul>
    <p>We don&apos;t sell your data, show ads, or use your clips to train AI models.</p>

    <h2>Who else handles it</h2>
    <ul>
      <li><b>Cloudflare</b> hosts the site, its database, and clip storage.</li>
      <li><b>Google and Twitch</b> handle signing in.</li>
      <li><b>Zernio, TikTok, Instagram, and YouTube</b> receive a clip and its caption when you post it to an account you connected.</li>
      <li><b>Discord</b> receives review alerts, if you turn them on.</li>
      <li><b>Your clippers</b>, if you invite any. They can watch your clips that are waiting for review or were decided in the last two weeks. They see each other&apos;s names, reactions, notes, and reaction recordings, but never each other&apos;s email addresses. Only you approve or post clips.</li>
    </ul>

    <h2>How long it&apos;s kept</h2>
    <ul>
      <li>Your workspace is kept until you delete it.</li>
      <li>Full stream recordings are kept for the number of days you choose (Settings → Recordings).</li>
      <li>Each clip&apos;s editable source footage is removed after a while to save storage. The finished clip stays.</li>
      <li>Deleting a clip also deletes its team reactions and reaction recordings.</li>
    </ul>

    <h2>Your choices</h2>
    <ul>
      <li><b>Download your data:</b> Settings → Account &amp; data → Download.</li>
      <li><b>Delete everything:</b> Settings → Account &amp; data → Delete workspace. This removes your clips, recordings, settings, connected accounts, sign-ins, and team data, including reactions and recordings you made on other teams. Posts already published on TikTok, Instagram, or YouTube stay there; delete those on the platform.</li>
      <li><b>Leave a team</b> from its review page. The owner can remove you too.</li>
      <li><b>Anything else</b>, such as a correction or a question about your data: write to <a href={"mailto:" + LEGAL_CONTACT}>{LEGAL_CONTACT}</a>.</li>
    </ul>

    <h2>Children</h2>
    <p>Clipflow isn&apos;t meant for anyone under 13, or under the age the platforms you post to require.</p>

    <h2>Changes</h2>
    <p>If this policy changes in a way that matters, the date above changes and we&apos;ll tell you in the dashboard.</p>
  </LegalPage>;
}
