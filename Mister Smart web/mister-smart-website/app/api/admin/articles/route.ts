import { NextRequest, NextResponse } from "next/server";
import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/db/prisma";
import { getSession } from "@/lib/auth/session";
import { isAdminRole } from "@/lib/auth/rbac";

const fields = ["slug", "titleAr", "titleEn", "excerptAr", "excerptEn", "contentAr", "contentEn", "seoTitleAr", "seoTitleEn", "seoDescriptionAr", "seoDescriptionEn"] as const;
type ArticleInput = Record<(typeof fields)[number], string> & { isPublished: boolean };

function cleanInput(value: unknown): ArticleInput | null {
  if (!value || typeof value !== "object") return null;
  const body = value as Record<string, unknown>;
  const result = Object.fromEntries(fields.map((field) => [field, String(body[field] ?? "").trim()])) as unknown as ArticleInput;
  result.slug = result.slug.toLowerCase().replace(/[^a-z0-9-]+/g, "-").replace(/^-+|-+$/g, "");
  result.isPublished = Boolean(body.isPublished);
  if (!result.slug || !result.titleAr || !result.titleEn || !result.excerptAr || !result.excerptEn || !result.contentAr || !result.contentEn) return null;
  if (result.slug.length > 120 || result.titleAr.length > 200 || result.titleEn.length > 200 || result.seoDescriptionAr.length > 320 || result.seoDescriptionEn.length > 320) return null;
  return result;
}

async function authorized() {
  const session = await getSession();
  return session && isAdminRole(session.role) ? session : null;
}

export async function GET() {
  if (!(await authorized())) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const articles = await prisma.article.findMany({ orderBy: { updatedAt: "desc" } });
  return NextResponse.json({ articles });
}

export async function POST(request: NextRequest) {
  const session = await authorized();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  try {
    const data = cleanInput(await request.json());
    if (!data) return NextResponse.json({ error: "يرجى تعبئة الحقول المطلوبة والتأكد من أطوالها." }, { status: 400 });
    const article = await prisma.article.create({ data: { ...data, publishedAt: data.isPublished ? new Date() : null } });
    revalidatePath("/ar/articles");
    revalidatePath("/en/articles");
    revalidatePath(`/ar/articles/${article.slug}`);
    revalidatePath(`/en/articles/${article.slug}`);
    await prisma.auditLog.create({ data: { actorId: session.userId === "admin-owner" ? undefined : session.userId, action: "ARTICLE_CREATED", entityType: "Article", entityId: article.id, details: article.slug } });
    return NextResponse.json({ article }, { status: 201 });
  } catch (error) {
    console.error("[admin articles POST] Failed to save article:", error);
    if (error && typeof error === "object" && "code" in error && error.code === "P2002") return NextResponse.json({ error: "الرابط المختصر مستخدم مسبقًا." }, { status: 409 });
    return NextResponse.json({ error: "تعذر حفظ المقال." }, { status: 500 });
  }
}

export async function PUT(request: NextRequest) {
  const session = await authorized();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  try {
    const body = await request.json();
    const id = typeof body.id === "string" ? body.id : "";
    const data = cleanInput(body);
    if (!id || !data) return NextResponse.json({ error: "يرجى تعبئة الحقول المطلوبة والتأكد من أطوالها." }, { status: 400 });
    const prior = await prisma.article.findUnique({ where: { id }, select: { publishedAt: true } });
    if (!prior) return NextResponse.json({ error: "المقال غير موجود." }, { status: 404 });
    const article = await prisma.article.update({ where: { id }, data: { ...data, publishedAt: data.isPublished ? (prior.publishedAt ?? new Date()) : null } });
    revalidatePath("/ar/articles");
    revalidatePath("/en/articles");
    revalidatePath(`/ar/articles/${article.slug}`);
    revalidatePath(`/en/articles/${article.slug}`);
    await prisma.auditLog.create({ data: { actorId: session.userId === "admin-owner" ? undefined : session.userId, action: "ARTICLE_UPDATED", entityType: "Article", entityId: article.id, details: article.slug } });
    return NextResponse.json({ article });
  } catch (error) {
    console.error("[admin articles PUT] Failed to update article:", error);
    if (error && typeof error === "object" && "code" in error && error.code === "P2002") return NextResponse.json({ error: "الرابط المختصر مستخدم مسبقًا." }, { status: 409 });
    return NextResponse.json({ error: "تعذر تحديث المقال." }, { status: 500 });
  }
}

export async function DELETE(request: NextRequest) {
  const session = await authorized();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  try {
    const id = request.nextUrl.searchParams.get("id") || "";
    if (!id) return NextResponse.json({ error: "معرف المقال مطلوب." }, { status: 400 });
    const deleted = await prisma.article.delete({ where: { id } });
    revalidatePath("/ar/articles");
    revalidatePath("/en/articles");
    revalidatePath(`/ar/articles/${deleted.slug}`);
    revalidatePath(`/en/articles/${deleted.slug}`);
    await prisma.auditLog.create({
      data: {
        actorId: session.userId === "admin-owner" ? undefined : session.userId,
        action: "ARTICLE_DELETED",
        entityType: "Article",
        entityId: id,
        details: deleted.slug,
      },
    });
    return NextResponse.json({ ok: true });
  } catch {
    return NextResponse.json({ error: "تعذر حذف المقال." }, { status: 500 });
  }
}
