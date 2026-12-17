import { NextResponse } from "next/server";
import { requireAdminSession } from "@/lib/admin-auth";
import { adminDb, errorResponse } from "@/lib/server-auth";
import { BAN_AUDIT_COLLECTION, type BanAuditEntry } from "@/lib/pool-bans";

export const dynamic = "force-dynamic";

/** The ban audit trail for the admin users page, newest first. */
export async function GET(request: Request) {
  try {
    await requireAdminSession(request);
    const snap = await adminDb().collection(BAN_AUDIT_COLLECTION).get();
    const entries = snap.docs
      .map((doc) => ({ id: doc.id, ...(doc.data() as BanAuditEntry) }))
      .sort((a, b) => (a.at < b.at ? 1 : a.at > b.at ? -1 : 0))
      .slice(0, 500);
    return NextResponse.json({ entries }, { headers: { "Cache-Control": "no-store" } });
  } catch (err) {
    return errorResponse(err);
  }
}
