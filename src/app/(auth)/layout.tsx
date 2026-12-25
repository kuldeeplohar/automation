import Link from "next/link";
import type { ReactNode } from "react";
import { APP_NAME } from "@/shared/app-name";
import { ThemeToggle } from "../_components/theme-toggle";

export default function AuthLayout({ children }: { children: ReactNode }) {
  return (
    <div className="flex min-h-dvh flex-col">
      <header className="pt-safe flex h-16 items-center justify-between px-4 sm:px-6">
        <Link href="/" className="flex min-h-11 items-center gap-2 font-semibold">
          <span className="flex size-8 items-center justify-center rounded-md bg-accent text-sm font-bold text-accent-foreground" aria-hidden>
            {APP_NAME.charAt(0)}
          </span>
          {APP_NAME}
        </Link>
        <ThemeToggle />
      </header>
      <main id="main" className="flex flex-1 items-start justify-center px-4 pt-6 pb-16 sm:items-center sm:pt-0">
        <div className="w-full max-w-sm">{children}</div>
      </main>
    </div>
  );
}
