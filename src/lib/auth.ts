import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { nextCookies } from "better-auth/next-js";
import { db } from "@/db/client";
import * as schema from "@/db/schema";
import { sendTransactionalEmail } from "@/lib/mailer";

/**
 * Better Auth server configuration.
 *
 * Adheres to Constitution Principle I & VIII:
 * - Self-hosted email/password authentication only (no OAuth/social logins).
 * - Standard login without email verification; password reset delivered via
 *   transactional SMTP mailer.
 */
export const auth = betterAuth({
  baseURL:
    process.env.BETTER_AUTH_URL ??
    process.env.NEXT_PUBLIC_APP_URL ??
    "http://localhost:3000",
  secret: process.env.BETTER_AUTH_SECRET,
  database: drizzleAdapter(db, {
    provider: "pg",
    schema: {
      user: schema.users,
      session: schema.sessions,
      account: schema.accounts,
      verification: schema.verifications,
    },
  }),
  emailAndPassword: {
    enabled: true,
    requireEmailVerification: false,
    async sendResetPassword({ user, url }) {
      await sendTransactionalEmail({
        to: user.email,
        subject: "Reset your CertifiCat password",
        text: `Click the following link to reset your CertifiCat password:\n\n${url}\n\nIf you did not request a password reset, you can safely ignore this email.`,
        html: `<p>Click the link below to reset your CertifiCat password:</p><p><a href="${url}">Reset Password</a></p><p>If you did not request a password reset, you can safely ignore this email.</p>`,
      });
    },
  },
  plugins: [nextCookies()],
});

export type AuthSession = typeof auth.$Infer.Session;
