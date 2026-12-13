import { NextResponse } from "next/server";
import { prisma } from "@/lib/db/prisma";

export async function GET() {
  try {
    const services = await prisma.service.findMany({
      where: { isPublished: true, deletedAt: null },
      orderBy: { createdAt: "desc" },
    });
    return NextResponse.json({ services });
  } catch {
    return NextResponse.json({ services: [] });
  }
}
