import { NextResponse } from "next/server";
import { getPublicPaymentOptions } from "@/lib/tamqin";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const options = await getPublicPaymentOptions();
    return NextResponse.json({ ok: true, options });
  } catch {
    return NextResponse.json({ ok: false, error: "Could not load payment options" }, { status: 500 });
  }
}
