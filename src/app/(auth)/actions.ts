"use server";

import { runAction } from "@/server/action";
import { container } from "@/server/container";
import { setSessionCookie } from "@/server/session";
import type {
  EmailOnlyInput,
  LoginInput,
  ResetPasswordInput,
  SignUpInput,
} from "@/modules/auth/schemas/auth.schemas";
import type { ActionResult } from "@/shared/result";

/** Only same-site relative paths are allowed as a post-login destination. */
function safeNext(next: unknown, fallback: string): string {
  if (typeof next !== "string" || !next.startsWith("/") || next.startsWith("//") || next.startsWith("/\\")) return fallback;
  if (!/^\/(app|admin)(\/|$|\?)/.test(next)) return fallback;
  return next.slice(0, 500);
}

// Each action copies only the fields it expects, so extra keys such as `role` never reach the service.

export async function signUpAction(input: SignUpInput): Promise<ActionResult<{ status: "CHECK_EMAIL" }>> {
  return runAction("auth.signUp", (meta) =>
    container().services.auth.signUp(
      { name: input?.name, email: input?.email, password: input?.password, acceptTerms: input?.acceptTerms },
      meta,
    ),
  );
}

export async function loginAction(input: LoginInput & { next?: string }): Promise<ActionResult<{ redirectTo: string }>> {
  return runAction("auth.login", async (meta) => {
    const issued = await container().services.auth.login({ email: input?.email, password: input?.password }, meta);
    await setSessionCookie(issued.token, issued.expiresAt);
    const fallback = issued.user.role === "ADMIN" ? "/admin" : "/app";
    return { redirectTo: safeNext(input?.next, fallback) };
  });
}

export async function resendVerificationAction(input: EmailOnlyInput): Promise<ActionResult<{ status: "CHECK_EMAIL" }>> {
  return runAction("auth.resendVerification", (meta) => container().services.auth.resendVerification({ email: input?.email }, meta));
}

export async function verifyEmailAction(token: string): Promise<ActionResult<undefined>> {
  return runAction("auth.verifyEmail", async (meta) => {
    await container().services.auth.verifyEmail(token, meta);
    return undefined;
  });
}

export async function forgotPasswordAction(input: EmailOnlyInput): Promise<ActionResult<{ status: "CHECK_EMAIL" }>> {
  return runAction("auth.forgotPassword", (meta) => container().services.auth.requestPasswordReset({ email: input?.email }, meta));
}

export async function resetPasswordAction(input: ResetPasswordInput): Promise<ActionResult<undefined>> {
  return runAction("auth.resetPassword", async (meta) => {
    await container().services.auth.resetPassword(
      { token: input?.token, password: input?.password, confirmPassword: input?.confirmPassword },
      meta,
    );
    return undefined;
  });
}
