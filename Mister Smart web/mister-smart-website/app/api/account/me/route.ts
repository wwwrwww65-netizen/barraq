import { NextResponse } from "next/server";
import { getSession } from "@/lib/auth/session";

export const dynamic = "force-dynamic";

export async function GET() {
  const session = await getSession();
  if (!session) {
    return NextResponse.json(
      { authenticated: false, user: null },
      {
        status: 200,
        headers: { "Cache-Control": "no-store" },
      }
    );
  }
  return NextResponse.json(
    { authenticated: true, user: session },
    {
      status: 200,
      headers: { "Cache-Control": "no-store" },
    }
  );
}
