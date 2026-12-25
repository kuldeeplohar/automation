import type { MailMessage } from "./mailer";

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
}

function layout(title: string, body: string, actionLabel: string, actionUrl: string, footer: string): string {
  const url = escapeHtml(actionUrl);
  return `<!doctype html><html><body style="margin:0;background:#f6f7f9;font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif;color:#111827">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:32px 16px">
<table role="presentation" width="100%" style="max-width:520px;background:#ffffff;border-radius:8px;padding:32px">
<tr><td><h1 style="font-size:20px;margin:0 0 16px">${escapeHtml(title)}</h1>
<p style="font-size:15px;line-height:1.6;margin:0 0 24px">${body}</p>
<p style="margin:0 0 24px"><a href="${url}" style="display:inline-block;background:#0f766e;color:#ffffff;text-decoration:none;padding:12px 20px;border-radius:6px;font-weight:600">${escapeHtml(actionLabel)}</a></p>
<p style="font-size:13px;line-height:1.6;color:#4b5563;margin:0 0 8px">If the button does not work, copy this link into your browser:<br><span style="word-break:break-all">${url}</span></p>
<p style="font-size:13px;line-height:1.6;color:#4b5563;margin:16px 0 0">${escapeHtml(footer)}</p>
</td></tr></table></td></tr></table></body></html>`;
}

export function verifyEmailMessage(to: string, appName: string, url: string): MailMessage {
  const footer = "This link expires in 24 hours. If you did not create an account, you can ignore this email.";
  return {
    to,
    subject: `Verify your email for ${appName}`,
    text: `Confirm your email address to finish setting up ${appName}:\n\n${url}\n\n${footer}`,
    html: layout("Confirm your email", `Confirm your email address to finish setting up ${escapeHtml(appName)}.`, "Verify email", url, footer),
  };
}

export function resetPasswordMessage(to: string, appName: string, url: string): MailMessage {
  const footer = "This link expires in 1 hour and works once. If you did not ask for this, you can ignore this email; your password stays the same.";
  return {
    to,
    subject: `Reset your ${appName} password`,
    text: `Use this link to choose a new password:\n\n${url}\n\n${footer}`,
    html: layout("Reset your password", "Use the button below to choose a new password.", "Choose a new password", url, footer),
  };
}

export function passwordChangedMessage(to: string, appName: string, url: string): MailMessage {
  const footer = "If this was not you, reset your password straight away.";
  return {
    to,
    subject: `Your ${appName} password was changed`,
    text: `Your password was just changed and other devices were signed out.\n\n${footer}\n${url}`,
    html: layout("Your password was changed", "Your password was just changed and other devices were signed out.", "Review security", url, footer),
  };
}
