import Link from "next/link";
import type { ReactNode } from "react";
import { APP_NAME } from "@/shared/app-name";
import { ThemeToggle } from "../_components/theme-toggle";

export default function MarketingLayout({ children }: { children: ReactNode }) {
  const year = new Date().getFullYear();
  return (
    <div className="flex min-h-dvh flex-col">
      <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-50 focus:rounded-md focus:bg-surface focus:px-3 focus:py-2">
        Skip to content
      </a>
      <header className="pt-safe border-b border-border">
        <div className="mx-auto flex h-16 max-w-5xl items-center justify-between gap-3 px-4 sm:px-6">
          <Link href="/" className="flex min-h-11 items-center gap-2 font-semibold">
            <span className="flex size-8 items-center justify-center rounded-md bg-accent text-sm font-bold text-accent-foreground" aria-hidden>
              {APP_NAME.charAt(0)}
            </span>
            {APP_NAME}
          </Link>
          <nav className="flex items-center gap-1" aria-label="Site">
            <ThemeToggle />
            <Link href="/login" className="hidden min-h-11 items-center rounded-md px-3 text-sm font-medium hover:bg-surface-muted sm:inline-flex">
              Sign in
            </Link>
            <Link href="/signup" className="inline-flex min-h-11 items-center rounded-md bg-accent px-4 text-sm font-medium text-accent-foreground hover:bg-accent-hover">
              Get started
            </Link>
          </nav>
        </div>
      </header>
      <main id="main" className="flex-1">
        {children}
      </main>
      <footer className="pb-safe border-t border-border">
        <div className="mx-auto flex max-w-5xl flex-col gap-3 px-4 py-8 text-sm text-muted-foreground sm:flex-row sm:items-center sm:justify-between sm:px-6">
          <p>© {year} {APP_NAME}. Not affiliated with or endorsed by Meta Platforms, Inc.</p>
          <nav className="flex flex-wrap gap-4" aria-label="Legal">
            <Link href="/privacy" className="hover:text-foreground">Privacy</Link>
            <Link href="/terms" className="hover:text-foreground">Terms</Link>
            <Link href="/data-deletion" className="hover:text-foreground">Data deletion</Link>
          </nav>
        </div>
      </footer>
    </div>
  );
}
