import { NextResponse } from "next/server";
import { requireAdminSession } from "@/lib/admin-auth";

export async function GET(request: Request) {
  try {
    const session = await requireAdminSession(request);
    return NextResponse.json({ authenticated: true, username: session.username, role: session.role });
  } catch {
    return NextResponse.json({ authenticated: false }, { status: 401 });
  }
}
