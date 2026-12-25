"use client";

import Link from "next/link";
import { useEffect } from "react";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { cn } from "@/lib/utils";

interface ErrorPageProps {
  error: Error & { digest?: string };
  reset: () => void;
}

export default function GlobalError({ error, reset }: ErrorPageProps) {
  useEffect(() => {
    console.error("[CertifiCat] Unhandled route error:", error);
  }, [error]);

  return (
    <main className="flex min-h-screen flex-col items-center justify-center bg-background px-4 py-16 text-foreground">
      <Card role="alert" className="w-full max-w-md text-center">
        <CardHeader className="items-center">
          <Badge variant="destructive" className="uppercase tracking-wider">
            Something went wrong
          </Badge>
          <CardTitle className="pt-2 text-2xl">
            An unexpected error occurred
          </CardTitle>
          <CardDescription>
            {error.message || "Please try again or return to the home page."}
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          {error.digest ? (
            <p className="rounded-base border-2 border-border bg-background px-3 py-1.5 font-mono text-xs text-foreground/80">
              Error ID: {error.digest}
            </p>
          ) : null}
          <div className="flex flex-col justify-center gap-3 sm:flex-row">
            <Button type="button" onClick={() => reset()}>
              Try again
            </Button>
            <Link
              href="/"
              className={cn(buttonVariants({ variant: "neutral" }))}
            >
              Back home
            </Link>
          </div>
        </CardContent>
      </Card>
    </main>
  );
}
