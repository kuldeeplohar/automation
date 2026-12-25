import { z } from "zod";

export const emailSchema = z
  .string({ error: "Enter your email address." })
  .trim()
  .toLowerCase()
  .min(1, "Enter your email address.")
  .max(254, "Email address is too long.")
  .pipe(z.email({ error: "Enter a valid email address." }));

export const PASSWORD_MIN = 10;
export const PASSWORD_MAX = 128;

export const newPasswordSchema = z
  .string({ error: "Enter a password." })
  .min(PASSWORD_MIN, `Use at least ${PASSWORD_MIN} characters.`)
  .max(PASSWORD_MAX, `Use at most ${PASSWORD_MAX} characters.`)
  .refine((v) => v.trim().length >= PASSWORD_MIN, "A password cannot be mostly spaces.");

const existingPasswordSchema = z
  .string({ error: "Enter your password." })
  .min(1, "Enter your password.")
  .max(PASSWORD_MAX, "Email or password is incorrect.");

export const nameSchema = z.string().trim().min(1, "Enter your name.").max(100, "Name is too long.");

/** Strict: unknown keys (such as `role`) are rejected. */
export const signUpSchema = z
  .strictObject({
    name: nameSchema,
    email: emailSchema,
    password: newPasswordSchema,
    acceptTerms: z.literal(true, { error: "Please accept the terms and privacy policy." }),
  })
  .refine((v) => v.password.toLowerCase() !== v.email, { path: ["password"], message: "Do not use your email as your password." });
export type SignUpInput = z.input<typeof signUpSchema>;

export const loginSchema = z.strictObject({ email: emailSchema, password: existingPasswordSchema });
export type LoginInput = z.input<typeof loginSchema>;

export const emailOnlySchema = z.strictObject({ email: emailSchema });
export type EmailOnlyInput = z.input<typeof emailOnlySchema>;

export const tokenSchema = z.string().trim().min(20).max(200).regex(/^[A-Za-z0-9_-]+$/);

export const resetPasswordSchema = z
  .strictObject({ token: tokenSchema, password: newPasswordSchema, confirmPassword: z.string() })
  .refine((v) => v.password === v.confirmPassword, { path: ["confirmPassword"], message: "Passwords do not match." });
export type ResetPasswordInput = z.input<typeof resetPasswordSchema>;

export const changePasswordSchema = z
  .strictObject({ currentPassword: existingPasswordSchema, newPassword: newPasswordSchema, confirmPassword: z.string() })
  .refine((v) => v.newPassword === v.confirmPassword, { path: ["confirmPassword"], message: "Passwords do not match." })
  .refine((v) => v.newPassword !== v.currentPassword, { path: ["newPassword"], message: "Choose a password you have not used here." });
export type ChangePasswordInput = z.input<typeof changePasswordSchema>;

export const profileSchema = z.strictObject({ name: nameSchema, locale: z.enum(["en", "hinglish"]) });
export type ProfileInput = z.input<typeof profileSchema>;

export const deleteAccountSchema = z.strictObject({
  password: existingPasswordSchema,
  confirm: z.literal("DELETE", { error: 'Type DELETE in capital letters to confirm.' }),
});
export type DeleteAccountInput = z.input<typeof deleteAccountSchema>;
