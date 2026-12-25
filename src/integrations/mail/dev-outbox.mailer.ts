import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import type { Mailer, MailMessage } from "./mailer";

/**
 * Development only: writes each email to `.dev-mail/<timestamp>.html` instead
 * of sending it, so links never end up in logs. Refused in production by env
 * validation.
 */
export class DevOutboxMailer implements Mailer {
  constructor(private readonly dir = path.join(process.cwd(), ".dev-mail")) {}

  async send(message: MailMessage): Promise<void> {
    await mkdir(this.dir, { recursive: true });
    const file = path.join(this.dir, `${new Date().toISOString().replace(/[:.]/g, "-")}.html`);
    const html = `<!-- to: ${message.to} | subject: ${message.subject} -->\n${message.html}`;
    await writeFile(file, html, "utf8");
  }
}

/** Test double that keeps messages in memory. */
export class MemoryMailer implements Mailer {
  readonly sent: MailMessage[] = [];
  async send(message: MailMessage): Promise<void> {
    this.sent.push(message);
  }
}
