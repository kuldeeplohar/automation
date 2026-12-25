"use client";

import { WifiOff } from "lucide-react";
import { useSyncExternalStore } from "react";
import { useT } from "@/shared/i18n/i18n-provider";

function subscribe(callback: () => void) {
  window.addEventListener("online", callback);
  window.addEventListener("offline", callback);
  return () => {
    window.removeEventListener("online", callback);
    window.removeEventListener("offline", callback);
  };
}

export function OfflineBanner() {
  const t = useT();
  const online = useSyncExternalStore(subscribe, () => navigator.onLine, () => true);
  if (online) return null;
  return (
    <div role="status" className="flex items-center gap-2 bg-warning-soft px-4 py-2 text-sm text-warning-soft-foreground">
      <WifiOff className="size-4 shrink-0" aria-hidden />
      {t("common.offline")}
    </div>
  );
}
