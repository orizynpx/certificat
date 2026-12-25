"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useState, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { requestPasswordReset, resetPassword } from "@/lib/auth-client";

function ResetPasswordForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const token = searchParams.get("token");

  const [email, setEmail] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  async function handleRequestReset(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setSuccess(null);
    setPending(true);

    try {
      const redirectTo =
        typeof window !== "undefined"
          ? `${window.location.origin}/reset-password`
          : "/reset-password";

      const result = await requestPasswordReset({
        email: email.trim(),
        redirectTo,
      });

      if (result.error) {
        setError(result.error.message ?? "Unable to send password reset email.");
        return;
      }

      setSuccess(
        "If an account exists for that email, a password reset link has been sent.",
      );
    } catch {
      setError("An unexpected error occurred while requesting a password reset.");
    } finally {
      setPending(false);
    }
  }

  async function handleConfirmReset(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setSuccess(null);

    if (newPassword !== confirmPassword) {
      setError("Passwords do not match.");
      return;
    }

    if (!token) {
      setError("Missing or invalid password reset token.");
      return;
    }

    setPending(true);

    try {
      const result = await resetPassword({
        newPassword,
        token,
      });

      if (result.error) {
        setError(result.error.message ?? "Unable to reset password.");
        return;
      }

      setSuccess("Your password has been updated. Redirecting to sign in...");
      setTimeout(() => {
        router.push("/sign-in");
      }, 1500);
    } catch {
      setError("An unexpected error occurred while resetting your password.");
    } finally {
      setPending(false);
    }
  }

  if (token) {
    return (
      <div className="space-y-6">
        <div className="space-y-1.5">
          <h1 className="text-2xl font-heading tracking-tight">
            Set a new password
          </h1>
          <p className="text-sm text-foreground/75">
            Enter a new password for your CertifiCat account.
          </p>
        </div>

        <form onSubmit={handleConfirmReset} className="space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="new-password">New password</Label>
            <Input
              id="new-password"
              name="newPassword"
              type="password"
              required
              minLength={8}
              autoComplete="new-password"
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              placeholder="At least 8 characters"
            />
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="confirm-password">Confirm new password</Label>
            <Input
              id="confirm-password"
              name="confirmPassword"
              type="password"
              required
              minLength={8}
              autoComplete="new-password"
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
            />
          </div>

          {error ? (
            <p
              role="alert"
              className="rounded-base border-2 border-border bg-destructive/15 px-3 py-2 text-sm font-heading text-destructive shadow-shadow"
            >
              {error}
            </p>
          ) : null}

          {success ? (
            <p
              role="status"
              className="rounded-base border-2 border-border bg-chart-4/30 px-3 py-2 text-sm font-heading text-foreground shadow-shadow"
            >
              {success}
            </p>
          ) : null}

          <Button type="submit" disabled={pending} className="w-full">
            {pending ? "Updating password..." : "Update password"}
          </Button>
        </form>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="space-y-1.5">
        <h1 className="text-2xl font-heading tracking-tight">
          Reset your password
        </h1>
        <p className="text-sm text-foreground/75">
          Enter your email address and we&apos;ll send you a reset link.
        </p>
      </div>

      <form onSubmit={handleRequestReset} className="space-y-4">
        <div className="space-y-1.5">
          <Label htmlFor="email">Email</Label>
          <Input
            id="email"
            name="email"
            type="email"
            required
            autoComplete="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="you@example.com"
          />
        </div>

        {error ? (
          <p
            role="alert"
            className="rounded-base border-2 border-border bg-destructive/15 px-3 py-2 text-sm font-heading text-destructive shadow-shadow"
          >
            {error}
          </p>
        ) : null}

        {success ? (
          <p
            role="status"
            className="rounded-base border-2 border-border bg-chart-4/30 px-3 py-2 text-sm font-heading text-foreground shadow-shadow"
          >
            {success}
          </p>
        ) : null}

        <Button type="submit" disabled={pending} className="w-full">
          {pending ? "Sending reset link..." : "Send reset link"}
        </Button>
      </form>

      <p className="text-center text-sm text-foreground/75">
        Remembered your password?{" "}
        <Link
          href="/sign-in"
          className="rounded-base font-heading text-foreground underline-offset-4 hover:underline focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
        >
          Sign in
        </Link>
      </p>
    </div>
  );
}

export default function ResetPasswordPage() {
  return (
    <Suspense
      fallback={
        <div className="py-8 text-center text-sm text-foreground/75">
          Loading...
        </div>
      }
    >
      <ResetPasswordForm />
    </Suspense>
  );
}
