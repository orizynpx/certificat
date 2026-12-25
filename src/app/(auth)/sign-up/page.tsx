"use client";

import Link from "next/link";
import { useState, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { sendVerificationEmail, signUp } from "@/lib/auth-client";

export default function SignUpPage() {
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [verificationSent, setVerificationSent] = useState(false);
  const [resendMessage, setResendMessage] = useState<string | null>(null);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setPending(true);

    try {
      const result = await signUp.email({
        name: name.trim(),
        email: email.trim(),
        password,
        callbackURL: "/dashboard",
      });

      if (result.error) {
        setError(result.error.message ?? "Unable to create account.");
        return;
      }

      setVerificationSent(true);
    } catch {
      setError("An unexpected error occurred while creating your account.");
    } finally {
      setPending(false);
    }
  }

  async function handleResendVerification() {
    setResendMessage(null);
    setError(null);
    const result = await sendVerificationEmail({
      email: email.trim(),
      callbackURL: "/dashboard",
    });
    if (result.error) {
      setError(result.error.message ?? "Could not resend verification email.");
    } else {
      setResendMessage("Verification email resent. Please check your inbox.");
    }
  }

  if (verificationSent) {
    return (
      <div className="space-y-4">
        <h1 className="text-2xl font-heading tracking-tight">
          Verify your email
        </h1>
        <p className="text-sm text-foreground/80">
          We sent a verification link to{" "}
          <span className="font-heading text-foreground">{email}</span>. Open
          the link in your email to activate your CertifiCat workspace.
        </p>
        {resendMessage ? (
          <p
            role="status"
            className="rounded-base border-2 border-border bg-chart-4/30 px-3 py-2 text-sm font-heading text-foreground shadow-shadow"
          >
            {resendMessage}
          </p>
        ) : null}
        {error ? (
          <p
            role="alert"
            className="rounded-base border-2 border-border bg-destructive/15 px-3 py-2 text-sm font-heading text-destructive shadow-shadow"
          >
            {error}
          </p>
        ) : null}
        <div className="flex flex-col gap-3 pt-2">
          <Button
            type="button"
            variant="neutral"
            onClick={handleResendVerification}
            className="w-full"
          >
            Resend verification email
          </Button>
          <Link
            href="/sign-in"
            className="rounded-base text-center text-sm font-heading text-foreground underline-offset-4 hover:underline focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
          >
            Back to sign in
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="space-y-1.5">
        <h1 className="text-2xl font-heading tracking-tight">
          Create your CertifiCat account
        </h1>
        <p className="text-sm text-foreground/75">
          Start designing and exporting personalized certificates.
        </p>
      </div>

      <form onSubmit={handleSubmit} className="space-y-4">
        <div className="space-y-1.5">
          <Label htmlFor="name">Name</Label>
          <Input
            id="name"
            name="name"
            type="text"
            required
            autoComplete="name"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Your name"
          />
        </div>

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
          <Label htmlFor="password">Password</Label>
          <Input
            id="password"
            name="password"
            type="password"
            required
            minLength={8}
            autoComplete="new-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder="At least 8 characters"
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

        <Button type="submit" disabled={pending} className="w-full">
          {pending ? "Creating account..." : "Sign up"}
        </Button>
      </form>

      <p className="text-center text-sm text-foreground/75">
        Already have an account?{" "}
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
