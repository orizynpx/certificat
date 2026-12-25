"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { sendVerificationEmail, signIn } from "@/lib/auth-client";

export default function SignInPage() {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [unverified, setUnverified] = useState(false);
  const [resendMessage, setResendMessage] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setUnverified(false);
    setResendMessage(null);
    setPending(true);

    try {
      const result = await signIn.email({
        email: email.trim(),
        password,
        callbackURL: "/dashboard",
      });

      if (result.error) {
        const message = result.error.message ?? "Invalid email or password.";
        setError(message);
        if (
          result.error.status === 403 ||
          message.toLowerCase().includes("verif")
        ) {
          setUnverified(true);
        }
        return;
      }

      router.push("/dashboard");
      router.refresh();
    } catch {
      setError("An unexpected error occurred while signing in.");
    } finally {
      setPending(false);
    }
  }

  async function handleResendVerification() {
    setResendMessage(null);
    const result = await sendVerificationEmail({
      email: email.trim(),
      callbackURL: "/dashboard",
    });
    if (result.error) {
      setError(result.error.message ?? "Could not resend verification email.");
    } else {
      setResendMessage("Verification email sent. Please check your inbox.");
    }
  }

  return (
    <div className="space-y-6">
      <div className="space-y-1.5">
        <h1 className="text-2xl font-heading tracking-tight">
          Sign in to CertifiCat
        </h1>
        <p className="text-sm text-foreground/75">
          Access your private certificate workspace.
        </p>
      </div>

      <form onSubmit={handleSubmit} className="space-y-4">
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

        <div className="space-y-1.5">
          <div className="flex items-center justify-between gap-2">
            <Label htmlFor="password">Password</Label>
            <Link
              href="/reset-password"
              className="rounded-base text-xs font-heading text-foreground/80 underline-offset-4 hover:underline focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
            >
              Forgot password?
            </Link>
          </div>
          <Input
            id="password"
            name="password"
            type="password"
            required
            autoComplete="current-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
        </div>

        {error ? (
          <div
            role="alert"
            className="space-y-2 rounded-base border-2 border-border bg-destructive/15 px-3 py-2.5 text-sm text-foreground shadow-shadow"
          >
            <p className="font-heading text-destructive">{error}</p>
            {unverified ? (
              <Button
                type="button"
                variant="neutral"
                size="xs"
                onClick={handleResendVerification}
              >
                Resend verification email
              </Button>
            ) : null}
          </div>
        ) : null}

        {resendMessage ? (
          <p
            role="status"
            className="rounded-base border-2 border-border bg-chart-4/30 px-3 py-2 text-sm font-heading text-foreground shadow-shadow"
          >
            {resendMessage}
          </p>
        ) : null}

        <Button type="submit" disabled={pending} className="w-full">
          {pending ? "Signing in..." : "Sign in"}
        </Button>
      </form>

      <p className="text-center text-sm text-foreground/75">
        Don&apos;t have an account?{" "}
        <Link
          href="/sign-up"
          className="rounded-base font-heading text-foreground underline-offset-4 hover:underline focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
        >
          Sign up
        </Link>
      </p>
    </div>
  );
}
