import type { Metadata } from "next";
import { APP_NAME } from "@/shared/app-name";
import { LegalPage } from "../prose";

export const metadata: Metadata = { title: "Privacy Policy" };

export default function PrivacyPage() {
  return (
    <LegalPage title="Privacy Policy" updated="23 December 2026">
      <p>
        This policy explains what {APP_NAME} (&quot;we&quot;) stores, why, and how you control it. The operator of this installation is responsible for
        your data and should add their legal name and contact address here before going live.
      </p>
      <h2>What we store</h2>
      <ul>
        <li>Your account: name, email address, a one-way hash of your password, language and sign-in sessions (device and IP address).</li>
        <li>Your Meta connection: your app ID, and your app secret and access tokens encrypted with AES-256-GCM. We never ask for your Facebook or Instagram password.</li>
        <li>Content you create: posts, media, templates, AI generations, automation rules and their run logs.</li>
        <li>Messages and comments received by your connected Pages and Instagram accounts, so you can read and reply to them in the inbox.</li>
        <li>Security records (audit log) of sign-ins and important changes.</li>
      </ul>
      <h2>How we use it</h2>
      <p>
        Only to provide the service you asked for: publishing, scheduling, AI content, replies and analytics for accounts you own. We do not sell
        data, show ads, or use your content or your customers&apos; messages to train AI models. AI requests are sent to OpenAI only when you use an AI
        feature.
      </p>
      <h2>Data from Meta</h2>
      <p>
        Data received through Meta&apos;s APIs is used only for the features you turn on, in line with Meta&apos;s Platform Terms and Developer Policies, and
        is deleted when you disconnect an account or delete your workspace.
      </p>
      <h2>Your choices</h2>
      <ul>
        <li>Download a copy of your data at any time from Settings → Your data.</li>
        <li>Delete your account from Settings → Delete account. Deletion is immediate and permanent.</li>
        <li>See <a href="/data-deletion" className="text-accent underline">data deletion instructions</a> for removing Meta access too.</li>
      </ul>
      <h2>Security</h2>
      <p>Secrets are encrypted at rest, sessions use secure HttpOnly cookies, and administrators cannot view your tokens or private messages.</p>
      <h2>Retention</h2>
      <p>Webhook events are kept for 30 days. Everything else is kept until you delete it or your account.</p>
    </LegalPage>
  );
}
