import { CalendarClock, MessageSquareReply, ShieldCheck, Sparkles } from "lucide-react";
import Link from "next/link";
import { APP_NAME } from "@/shared/app-name";
import { Alert } from "@/shared/ui/alert";

const FEATURES = [
  { icon: CalendarClock, title: "Plan and schedule", body: "A calendar for your Facebook Page and Instagram professional account posts, with format checks before anything goes out." },
  { icon: Sparkles, title: "AI content with your facts", body: "Captions, hashtags and images in English, Hindi or Hinglish, built only from the details you give." },
  { icon: MessageSquareReply, title: "Replies within the rules", body: "Comment and message automation that follows Meta's messaging windows, opt-outs and human handover." },
  { icon: ShieldCheck, title: "Your app, your data", body: "You connect your own Meta Business app. Tokens are encrypted and never shown again after saving." },
];

export default async function LandingPage({ searchParams }: { searchParams: Promise<{ deleted?: string }> }) {
  const { deleted } = await searchParams;
  return (
    <div className="mx-auto max-w-5xl px-4 sm:px-6">
      {deleted === "1" ? (
        <Alert tone="success" className="mt-6">
          Your account and its data have been deleted.
        </Alert>
      ) : null}
      <section className="py-16 sm:py-24">
        <h1 className="max-w-2xl text-3xl font-semibold tracking-tight text-balance sm:text-5xl">
          Publish and reply on Facebook and Instagram, without the busywork.
        </h1>
        <p className="mt-4 max-w-xl text-lg text-muted-foreground">
          {APP_NAME} schedules posts, drafts content with AI and handles routine replies for the Pages and Instagram professional accounts you
          own, using only official Meta APIs.
        </p>
        <div className="mt-8 flex flex-col gap-3 sm:flex-row">
          <Link href="/signup" className="inline-flex min-h-11 items-center justify-center rounded-md bg-accent px-5 font-medium text-accent-foreground hover:bg-accent-hover">
            Create a free account
          </Link>
          <Link href="/login" className="inline-flex min-h-11 items-center justify-center rounded-md border border-input px-5 font-medium hover:bg-surface-muted">
            Sign in
          </Link>
        </div>
      </section>
      <section aria-labelledby="features" className="border-t border-border py-12">
        <h2 id="features" className="sr-only">Features</h2>
        <ul className="grid gap-8 sm:grid-cols-2">
          {FEATURES.map((f) => (
            <li key={f.title} className="flex gap-4">
              <f.icon className="mt-1 size-5 shrink-0 text-accent" aria-hidden />
              <div>
                <h3 className="font-medium">{f.title}</h3>
                <p className="mt-1 text-sm text-muted-foreground">{f.body}</p>
              </div>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
