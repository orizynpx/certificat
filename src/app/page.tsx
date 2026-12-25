import Link from "next/link";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { cn } from "@/lib/utils";

const features = [
  {
    title: "Visual canvas editor",
    description:
      "Upload a PNG or JPEG template and place text or image layers with pixel-accurate positioning at any zoom level.",
  },
  {
    title: "Personalized bulk exports",
    description:
      "Map CSV columns or pasted tabular data to placeholders and download every certificate as a single ZIP archive.",
  },
  {
    title: "Privacy by design",
    description:
      "Recipient data is parsed in memory for the export run and discarded immediately — never stored in the database.",
  },
  {
    title: "Typography that behaves",
    description:
      "Control alignment, custom fonts, and overflow behavior so names and titles always fit their frames.",
  },
  {
    title: "PNG, JPEG & PDF",
    description:
      "Export individual items at their intrinsic canvas size or 96 DPI PDFs ready for print.",
  },
  {
    title: "Async export tracking",
    description:
      "Run large batches in the background, follow progress live, and download results from a temporary archive.",
  },
];

const steps = [
  {
    number: "01",
    title: "Upload a background",
    description:
      "Start from any PNG or JPEG certificate, badge, or card design.",
  },
  {
    number: "02",
    title: "Place your placeholders",
    description:
      "Bind dynamic text fields and preview them with sample recipient data.",
  },
  {
    number: "03",
    title: "Export one or a thousand",
    description:
      "Download a single file or map a dataset and generate a ZIP in bulk.",
  },
];

export default function Home() {
  return (
    <div className="flex min-h-screen flex-col bg-background text-foreground">
      <header className="border-b-2 border-border bg-secondary-background">
        <div className="mx-auto flex h-16 w-full max-w-6xl items-center justify-between gap-3 px-4 sm:px-6">
          <Link
            href="/"
            className="flex items-center gap-2.5 rounded-base text-lg font-heading tracking-tight focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
          >
            <span className="flex size-9 items-center justify-center rounded-base border-2 border-border bg-main text-sm font-heading text-main-foreground shadow-shadow">
              C
            </span>
            <span>CertifiCat</span>
          </Link>
          <nav aria-label="Primary" className="flex items-center gap-2 sm:gap-3">
            <Link
              href="/sign-in"
              className={cn(buttonVariants({ variant: "neutral", size: "sm" }))}
            >
              Sign in
            </Link>
            <Link
              href="/sign-up"
              className={cn(buttonVariants({ variant: "default", size: "sm" }))}
            >
              Get started
            </Link>
          </nav>
        </div>
      </header>

      <main className="flex-1">
        <section className="mx-auto grid w-full max-w-6xl items-center gap-12 px-4 py-14 sm:px-6 lg:grid-cols-2 lg:py-20">
          <div className="space-y-6">
            <Badge variant="default" className="uppercase tracking-wider">
              Self-hosted certificate studio
            </Badge>
            <div className="space-y-4">
              <h1 className="text-4xl font-heading tracking-tight text-balance sm:text-5xl">
                Design once. Personalize for everyone.
              </h1>
              <p className="max-w-xl text-base leading-7 text-foreground/80 sm:text-lg">
                CertifiCat turns your certificate, image, and PDF templates
                into personalized exports — one at a time or in bulk — without
                storing recipient data.
              </p>
            </div>
            <div className="flex flex-col gap-3 sm:flex-row">
              <Link
                href="/sign-up"
                className={cn(buttonVariants({ variant: "default", size: "lg" }))}
              >
                Create your workspace
              </Link>
              <Link
                href="/sign-in"
                className={cn(buttonVariants({ variant: "neutral", size: "lg" }))}
              >
                Sign in
              </Link>
            </div>
            <p className="text-sm text-foreground/75">
              Email and password only. No social logins, no paywalls.
            </p>
          </div>

          <Card aria-hidden="true" className="mx-auto w-full max-w-md bg-main/25 p-5">
            <div className="rounded-base border-2 border-border bg-secondary-background p-7 text-center shadow-shadow">
              <Badge variant="warning" className="uppercase tracking-[0.2em]">
                Certificate of Achievement
              </Badge>
              <p className="mt-4 text-xs font-base text-foreground/75">
                This certifies that
              </p>
              <p className="mt-2 text-2xl font-heading tracking-tight text-foreground">
                Jane Doe
              </p>
              <div className="mx-auto mt-3 h-0.5 w-32 bg-border" />
              <p className="mt-4 text-xs leading-5 text-foreground/80">
                has successfully completed the program with distinction.
              </p>
              <div className="mt-8 flex items-end justify-between text-[11px] font-heading text-foreground/80">
                <span>Date: 2026-12-25</span>
                <span className="border-t-2 border-border px-2 pt-1">
                  Signature
                </span>
              </div>
            </div>
          </Card>
        </section>

        <section className="border-y-2 border-border bg-secondary-background/60">
          <div className="mx-auto w-full max-w-6xl px-4 py-14 sm:px-6">
            <h2 className="text-2xl font-heading tracking-tight sm:text-3xl">
              Everything you need to ship polished credentials
            </h2>
            <p className="mt-2 max-w-2xl text-sm text-foreground/80 sm:text-base">
              Built for self-hosted teams that need reliable, privacy-friendly
              design and export tooling.
            </p>
            <div className="mt-8 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
              {features.map((feature) => (
                <Card key={feature.title} size="sm">
                  <CardHeader>
                    <CardTitle className="text-base">{feature.title}</CardTitle>
                  </CardHeader>
                  <CardContent>
                    <CardDescription className="leading-6">
                      {feature.description}
                    </CardDescription>
                  </CardContent>
                </Card>
              ))}
            </div>
          </div>
        </section>

        <section className="mx-auto w-full max-w-6xl px-4 py-14 sm:px-6">
          <h2 className="text-2xl font-heading tracking-tight sm:text-3xl">
            From template to ZIP in three steps
          </h2>
          <ol className="mt-8 grid gap-5 sm:grid-cols-3">
            {steps.map((step) => (
              <li key={step.number}>
                <Card size="sm" className="h-full">
                  <CardHeader>
                    <Badge variant="default" className="font-mono">
                      {step.number}
                    </Badge>
                    <CardTitle className="pt-1 text-base">
                      {step.title}
                    </CardTitle>
                  </CardHeader>
                  <CardContent>
                    <CardDescription className="leading-6">
                      {step.description}
                    </CardDescription>
                  </CardContent>
                </Card>
              </li>
            ))}
          </ol>

          <Card className="mt-12 bg-main/25 text-center">
            <CardContent className="space-y-4 py-2">
              <h2 className="text-xl font-heading tracking-tight sm:text-2xl">
                Ready to create your first certificate?
              </h2>
              <p className="text-sm text-foreground/80">
                Sign in to your workspace or create a new account in seconds.
              </p>
              <div className="flex flex-col justify-center gap-3 pt-2 sm:flex-row">
                <Link
                  href="/sign-in"
                  className={cn(
                    buttonVariants({ variant: "default", size: "lg" }),
                  )}
                >
                  Sign in
                </Link>
                <Link
                  href="/sign-up"
                  className={cn(
                    buttonVariants({ variant: "neutral", size: "lg" }),
                  )}
                >
                  Create account
                </Link>
              </div>
            </CardContent>
          </Card>
        </section>
      </main>

      <footer className="border-t-2 border-border bg-secondary-background">
        <div className="mx-auto flex w-full max-w-6xl flex-col items-center justify-between gap-2 px-4 py-6 text-sm text-foreground/80 sm:flex-row sm:px-6">
          <p>CertifiCat — self-hosted certificate design and export.</p>
          <Link
            href="/sign-in"
            className="rounded-base font-heading text-foreground underline-offset-4 hover:underline focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
          >
            Sign in
          </Link>
        </div>
      </footer>
    </div>
  );
}
