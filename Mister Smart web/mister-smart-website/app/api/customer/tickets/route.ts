import crypto from "crypto";
import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db/prisma";
import { getSession } from "@/lib/auth/session";
import { createTicketSchema } from "@/lib/validation/schemas";

export async function GET() {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const tickets = await prisma.supportTicket.findMany({
    where: { userId: session.userId },
    include: { messages: { where: { isInternal: false }, orderBy: { createdAt: "asc" } } },
    orderBy: { createdAt: "desc" },
  });
  return NextResponse.json({ tickets });
}

export async function POST(req: NextRequest) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const body = await req.json();
  const parsed = createTicketSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid input" }, { status: 400 });
  }

  const referenceCode = `TKT-${crypto.randomBytes(4).toString("hex").toUpperCase()}`;
  const ticket = await prisma.supportTicket.create({
    data: {
      referenceCode,
      userId: session.userId,
      productOrService: parsed.data.productOrService,
      issueType: parsed.data.issueType,
      priority: parsed.data.priority,
      subject: parsed.data.subject,
      status: "NEW",
      messages: {
        create: {
          senderId: session.userId,
          body: parsed.data.body,
          isInternal: false,
        },
      },
    },
  });

  return NextResponse.json({ ok: true, ticket }, { status: 201 });
}
