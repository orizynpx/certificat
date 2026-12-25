import Link from "next/link";
import type { ReactNode } from "react";
import { Card, CardContent } from "@/components/ui/card";

export default function AuthLayout({ children }: { children: ReactNode }) {
  return (
    <main className="flex min-h-screen flex-col items-center justify-center gap-6 bg-background px-4 py-12 text-foreground">
      <Link
        href="/"
        className="flex items-center gap-2.5 rounded-base text-lg font-heading tracking-tight focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
      >
        <span className="flex size-9 items-center justify-center rounded-base border-2 border-border bg-main text-sm font-heading text-main-foreground shadow-shadow">
          C
        </span>
        <span>CertifiCat</span>
      </Link>
      <Card className="w-full max-w-md">
        <CardContent className="pt-1">{children}</CardContent>
      </Card>
    </main>
  );
}
