import type { Metadata } from "next";
import { APP_NAME } from "@/shared/app-name";
import { LegalPage } from "../prose";

export const metadata: Metadata = { title: "Data deletion instructions" };

export default function DataDeletionPage() {
  return (
    <LegalPage title="Data deletion instructions" updated="23 December 2026">
      <p>You can delete the data {APP_NAME} holds about you at any time.</p>
      <h2>Delete everything</h2>
      <ul>
        <li>Sign in and open Settings.</li>
        <li>Under &quot;Delete account&quot;, type DELETE and enter your password.</li>
        <li>Your account, workspace, Meta connections, encrypted tokens, posts, media, templates, automations, contacts and messages are deleted immediately.</li>
      </ul>
      <h2>Remove access on Meta&apos;s side</h2>
      <ul>
        <li>In Meta Business Settings, remove the system user&apos;s access to your Pages and Instagram accounts, or delete the system user.</li>
        <li>You can also remove the app from your Business portfolio under Accounts → Apps.</li>
      </ul>
      <h2>If you messaged a business that uses {APP_NAME}</h2>
      <p>
        Contact that business directly and ask them to delete your conversation; they control that data. Sending STOP, UNSUBSCRIBE or BAND KARO in
        the chat stops automated messages immediately.
      </p>
    </LegalPage>
  );
}
