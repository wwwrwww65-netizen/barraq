import crypto from "crypto";
import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db/prisma";
import { getSession } from "@/lib/auth/session";
import { createOrderSchema } from "@/lib/validation/schemas";

export async function GET() {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const orders = await prisma.order.findMany({
    where: { userId: session.userId },
    include: { items: true },
    orderBy: { createdAt: "desc" },
  });
  return NextResponse.json({ orders });
}

export async function POST(req: NextRequest) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const body = await req.json();
  const parsed = createOrderSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid input" }, { status: 400 });
  }

  const referenceCode = `ORD-${crypto.randomBytes(4).toString("hex").toUpperCase()}`;
  const order = await prisma.order.create({
    data: {
      referenceCode,
      userId: session.userId,
      notes: parsed.data.notes,
      status: "NEW",
      items: {
        create: {
          title: parsed.data.title,
          productId: parsed.data.productId,
          serviceId: parsed.data.serviceId,
        },
      },
    },
    include: { items: true },
  });

  await prisma.auditLog.create({
    data: {
      actorId: session.userId,
      action: "ORDER_CREATED",
      entityType: "Order",
      entityId: order.id,
      details: referenceCode,
    },
  });

  return NextResponse.json({ ok: true, order }, { status: 201 });
}
