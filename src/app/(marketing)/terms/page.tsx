import type { Metadata } from "next";
import { APP_NAME } from "@/shared/app-name";
import { LegalPage } from "../prose";

export const metadata: Metadata = { title: "Terms of Service" };

export default function TermsPage() {
  return (
    <LegalPage title="Terms of Service" updated="23 December 2026">
      <p>By creating an account you agree to these terms. The operator of this installation should add their legal details before going live.</p>
      <h2>Your accounts and app</h2>
      <p>
        You connect your own Meta Business app and may only connect Facebook Pages and Instagram professional accounts that you or your organisation
        are authorised to manage. You are responsible for your app&apos;s settings, App Review and compliance with Meta&apos;s Platform Terms, Developer
        Policies and Messenger and Instagram messaging policies.
      </p>
      <h2>Acceptable use</h2>
      <ul>
        <li>No spam, unsolicited or bulk messages, or messaging people who have not contacted you.</li>
        <li>No fake engagement, scraping, or attempts to get around Meta&apos;s limits or access levels.</li>
        <li>No unlawful, deceptive or harmful content, including false claims about prices, offers or reviews.</li>
      </ul>
      <h2>AI content</h2>
      <p>AI output can be wrong. Review content before it is published. You are responsible for what is posted from your accounts.</p>
      <h2>Service</h2>
      <p>
        {APP_NAME} depends on Meta and other third-party services that may change or fail. We may suspend accounts that break these terms. Plans and
        limits are shown in the app.
      </p>
      <h2>Ending</h2>
      <p>You may delete your account at any time from Settings. We delete your data as described in the Privacy Policy.</p>
    </LegalPage>
  );
}
