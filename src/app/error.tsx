"use client";

import { useEffect } from "react";

interface ErrorPageProps {
  error: Error & { digest?: string };
  reset: () => void;
}

export default function GlobalError({ error, reset }: ErrorPageProps) {
  useEffect(() => {
    console.error("[CertifiCat] Unhandled route error:", error);
  }, [error]);

  return (
    <main className="flex min-h-screen flex-col items-center justify-center px-6 py-16 text-center">
      <div className="max-w-md space-y-4">
        <p className="text-sm font-medium uppercase tracking-wider text-neutral-500">
          Something went wrong
        </p>
        <h1 className="text-2xl font-semibold tracking-tight">
          An unexpected error occurred
        </h1>
        <p className="text-sm text-neutral-600">
          {error.message || "Please try again or return to the home page."}
        </p>
        {error.digest ? (
          <p className="font-mono text-xs text-neutral-400">
            Error ID: {error.digest}
          </p>
        ) : null}
        <div className="pt-2">
          <button
            type="button"
            onClick={() => reset()}
            className="inline-flex items-center justify-center rounded-md bg-neutral-900 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-neutral-700"
          >
            Try again
          </button>
        </div>
      </div>
    </main>
  );
}
