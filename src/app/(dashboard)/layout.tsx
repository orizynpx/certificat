import Link from "next/link";
import { redirect } from "next/navigation";
import { Suspense, type ReactNode } from "react";
import { SignOutButton } from "@/components/auth/SignOutButton";
import { Badge } from "@/components/ui/badge";
import { getCurrentSession } from "@/server/auth-guard";

async function AuthenticatedShell({ children }: { children: ReactNode }) {
  const session = await getCurrentSession();

  if (!session?.user) {
    redirect("/sign-in");
  }

  return (
    <>
      <header className="border-b-2 border-border bg-secondary-background">
        <div className="mx-auto flex min-h-16 max-w-7xl flex-wrap items-center justify-between gap-3 px-4 py-2 sm:px-6">
          <Link
            href="/dashboard"
            className="flex items-center gap-2.5 rounded-base text-base font-heading tracking-tight focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
          >
            <span className="flex size-8 items-center justify-center rounded-base border-2 border-border bg-main text-xs font-heading text-main-foreground shadow-shadow">
              C
            </span>
            <span>CertifiCat</span>
          </Link>
          <div className="flex flex-wrap items-center gap-3">
            <Badge
              variant="neutral"
              className="max-w-[220px] truncate font-base sm:max-w-xs"
            >
              {session.user.email}
            </Badge>
            <SignOutButton />
          </div>
        </div>
      </header>
      <main className="mx-auto w-full max-w-7xl flex-1 px-4 py-8 sm:px-6">
        {children}
      </main>
    </>
  );
}

/**
 * Authenticated workspace layout enforcing session verification per FR-001–FR-008.
 * Unauthenticated visitors are redirected to `/sign-in` server-side.
 */
export default function DashboardLayout({
  children,
}: {
  children: ReactNode;
}) {
  return (
    <div className="flex min-h-screen flex-col bg-background text-foreground">
      <Suspense
        fallback={
          <div className="flex flex-1 items-center justify-center p-8 text-sm font-heading text-foreground/75">
            Loading workspace...
          </div>
        }
      >
        <AuthenticatedShell>{children}</AuthenticatedShell>
      </Suspense>
    </div>
  );
}
