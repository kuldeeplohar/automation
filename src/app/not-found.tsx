import { FileQuestion } from "lucide-react";
import Link from "next/link";
import { getT } from "@/server/i18n";
import { Button } from "@/shared/ui/button";
import { EmptyState } from "@/shared/ui/empty-state";

export default async function NotFound() {
  const { t } = await getT();
  return (
    <main id="main" className="flex min-h-dvh items-center justify-center px-4">
      <EmptyState
        icon={FileQuestion}
        title={t("errors.notFoundTitle")}
        body={t("errors.notFoundBody")}
        action={
          <Button asChild>
            <Link href="/app">{t("errors.goHome")}</Link>
          </Button>
        }
      />
    </main>
  );
}
