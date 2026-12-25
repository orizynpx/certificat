import Link from "next/link";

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
    <div className="flex min-h-screen flex-col bg-white text-neutral-950 dark:bg-neutral-950 dark:text-neutral-50">
      <header className="border-b border-neutral-200 dark:border-neutral-800">
        <div className="mx-auto flex h-16 w-full max-w-6xl items-center justify-between px-4 sm:px-6">
          <Link
            href="/"
            className="flex items-center gap-2 text-lg font-semibold tracking-tight"
          >
            <span className="flex size-8 items-center justify-center rounded-lg bg-neutral-900 text-sm font-bold text-white dark:bg-neutral-100 dark:text-neutral-900">
              C
            </span>
            CertifiCat
          </Link>
          <nav className="flex items-center gap-2 sm:gap-4">
            <Link
              href="/sign-in"
              className="rounded-md px-3 py-2 text-sm font-medium text-neutral-700 transition-colors hover:bg-neutral-100 hover:text-neutral-950 dark:text-neutral-300 dark:hover:bg-neutral-800 dark:hover:text-neutral-50"
            >
              Sign in
            </Link>
            <Link
              href="/sign-up"
              className="rounded-md bg-neutral-900 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-neutral-700 dark:bg-neutral-100 dark:text-neutral-900 dark:hover:bg-neutral-300"
            >
              Get started
            </Link>
          </nav>
        </div>
      </header>

      <main className="flex-1">
        <section className="mx-auto grid w-full max-w-6xl items-center gap-12 px-4 py-16 sm:px-6 lg:grid-cols-2 lg:py-24">
          <div className="space-y-8">
            <span className="inline-flex items-center rounded-full border border-neutral-200 bg-neutral-50 px-3 py-1 text-xs font-medium uppercase tracking-wider text-neutral-600 dark:border-neutral-800 dark:bg-neutral-900 dark:text-neutral-400">
              Self-hosted certificate studio
            </span>
            <div className="space-y-4">
              <h1 className="text-4xl font-semibold tracking-tight text-balance sm:text-5xl">
                Design once. Personalize for everyone.
              </h1>
              <p className="max-w-xl text-lg leading-8 text-neutral-600 dark:text-neutral-400">
                CertifiCat turns your certificate, image, and PDF templates
                into personalized exports — one at a time or in bulk — without
                storing recipient data.
              </p>
            </div>
            <div className="flex flex-col gap-3 sm:flex-row">
              <Link
                href="/sign-up"
                className="inline-flex h-11 items-center justify-center rounded-lg bg-neutral-900 px-6 text-sm font-medium text-white transition-colors hover:bg-neutral-700 dark:bg-neutral-100 dark:text-neutral-900 dark:hover:bg-neutral-300"
              >
                Create your workspace
              </Link>
              <Link
                href="/sign-in"
                className="inline-flex h-11 items-center justify-center rounded-lg border border-neutral-300 px-6 text-sm font-medium transition-colors hover:bg-neutral-100 dark:border-neutral-700 dark:hover:bg-neutral-800"
              >
                Sign in
              </Link>
            </div>
            <p className="text-sm text-neutral-500 dark:text-neutral-400">
              Email and password only. No social logins, no paywalls.
            </p>
          </div>

          <div
            aria-hidden="true"
            className="relative mx-auto w-full max-w-md rounded-2xl border border-neutral-200 bg-neutral-50 p-6 shadow-sm dark:border-neutral-800 dark:bg-neutral-900"
          >
            <div className="rounded-xl border-4 border-double border-amber-700/40 bg-white p-8 text-center shadow-inner dark:bg-neutral-950">
              <p className="text-[10px] font-semibold uppercase tracking-[0.3em] text-amber-700 dark:text-amber-500">
                Certificate of Achievement
              </p>
              <p className="mt-4 text-xs text-neutral-500 dark:text-neutral-400">
                This certifies that
              </p>
              <p className="mt-2 text-2xl font-semibold tracking-tight">
                Jane Doe
              </p>
              <div className="mx-auto mt-3 h-px w-32 bg-neutral-300 dark:bg-neutral-700" />
              <p className="mt-4 text-xs leading-5 text-neutral-600 dark:text-neutral-400">
                has successfully completed the program with distinction.
              </p>
              <div className="mt-8 flex items-end justify-between text-[10px] text-neutral-500 dark:text-neutral-400">
                <span>Date: 2026-12-25</span>
                <span className="border-t border-neutral-400 px-2 pt-1 dark:border-neutral-600">
                  Signature
                </span>
              </div>
            </div>
          </div>
        </section>

        <section className="border-y border-neutral-200 bg-neutral-50 dark:border-neutral-800 dark:bg-neutral-900/50">
          <div className="mx-auto w-full max-w-6xl px-4 py-16 sm:px-6">
            <h2 className="text-2xl font-semibold tracking-tight">
              Everything you need to ship polished credentials
            </h2>
            <p className="mt-2 max-w-2xl text-neutral-600 dark:text-neutral-400">
              Built for self-hosted teams that need reliable, privacy-friendly
              design and export tooling.
            </p>
            <div className="mt-10 grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
              {features.map((feature) => (
                <article
                  key={feature.title}
                  className="rounded-xl border border-neutral-200 bg-white p-6 shadow-sm dark:border-neutral-800 dark:bg-neutral-950"
                >
                  <h3 className="text-base font-semibold">{feature.title}</h3>
                  <p className="mt-2 text-sm leading-6 text-neutral-600 dark:text-neutral-400">
                    {feature.description}
                  </p>
                </article>
              ))}
            </div>
          </div>
        </section>

        <section className="mx-auto w-full max-w-6xl px-4 py-16 sm:px-6">
          <h2 className="text-2xl font-semibold tracking-tight">
            From template to ZIP in three steps
          </h2>
          <ol className="mt-10 grid gap-8 sm:grid-cols-3">
            {steps.map((step) => (
              <li key={step.number}>
                <p className="text-sm font-semibold text-neutral-400 dark:text-neutral-500">
                  {step.number}
                </p>
                <h3 className="mt-2 text-base font-semibold">{step.title}</h3>
                <p className="mt-2 text-sm leading-6 text-neutral-600 dark:text-neutral-400">
                  {step.description}
                </p>
              </li>
            ))}
          </ol>
          <div className="mt-12 rounded-2xl border border-neutral-200 bg-neutral-50 p-8 text-center dark:border-neutral-800 dark:bg-neutral-900">
            <h2 className="text-xl font-semibold tracking-tight">
              Ready to create your first certificate?
            </h2>
            <p className="mt-2 text-sm text-neutral-600 dark:text-neutral-400">
              Sign in to your workspace or create a new account in seconds.
            </p>
            <div className="mt-6 flex flex-col justify-center gap-3 sm:flex-row">
              <Link
                href="/sign-in"
                className="inline-flex h-11 items-center justify-center rounded-lg bg-neutral-900 px-6 text-sm font-medium text-white transition-colors hover:bg-neutral-700 dark:bg-neutral-100 dark:text-neutral-900 dark:hover:bg-neutral-300"
              >
                Sign in
              </Link>
              <Link
                href="/sign-up"
                className="inline-flex h-11 items-center justify-center rounded-lg border border-neutral-300 px-6 text-sm font-medium transition-colors hover:bg-neutral-100 dark:border-neutral-700 dark:hover:bg-neutral-800"
              >
                Create account
              </Link>
            </div>
          </div>
        </section>
      </main>

      <footer className="border-t border-neutral-200 dark:border-neutral-800">
        <div className="mx-auto flex w-full max-w-6xl flex-col items-center justify-between gap-2 px-4 py-6 text-sm text-neutral-500 sm:flex-row sm:px-6 dark:text-neutral-400">
          <p>CertifiCat — self-hosted certificate design and export.</p>
          <Link
            href="/sign-in"
            className="font-medium text-neutral-700 hover:underline dark:text-neutral-300"
          >
            Sign in
          </Link>
        </div>
      </footer>
    </div>
  );
}
