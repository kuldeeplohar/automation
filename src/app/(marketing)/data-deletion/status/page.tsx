import type { Metadata } from "next";
import { container } from "@/server/container";
import { connectDb } from "@/shared/db/connection";
import { LegalPage } from "../../prose";

export const metadata: Metadata = { title: "Data deletion status", robots: { index: false } };

export default async function DeletionStatusPage({ searchParams }: { searchParams: Promise<{ code?: string }> }) {
  const { code } = await searchParams;
  await connectDb();
  const request = typeof code === "string" ? await container().services.dataDeletion.status(code) : null;
  return (
    <LegalPage title="Data deletion status" updated="when you checked">
      {request ? (
        <p>
          Request <span className="font-mono">{request.code}</span> was completed on {request.completedAt.toISOString().slice(0, 10)}. Your messages and contact details held for this business were deleted.
        </p>
      ) : (
        <p>We could not find this request. Check the code from Meta, or contact the business directly.</p>
      )}
    </LegalPage>
  );
}
