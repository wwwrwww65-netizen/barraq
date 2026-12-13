import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db/prisma";
import { getSession } from "@/lib/auth/session";
import { isAdminRole } from "@/lib/auth/rbac";
import { seal, unseal } from "@/lib/google-ads/credentials";

const SETTINGS_KEY = "google_ads_config";
const countries = new Set(["SA", "YE"]);
async function admin() { const session = await getSession(); return session && isAdminRole(session.role) ? session : null; }
function safeCustomerId(value: unknown) { return String(value ?? "").replace(/\D/g, "").slice(0, 10); }

export async function GET() {
  if (!await admin()) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const [setting, drafts, articles] = await Promise.all([
    prisma.setting.findUnique({ where: { key: SETTINGS_KEY } }),
    prisma.adsCampaignDraft.findMany({ orderBy: { updatedAt: "desc" } }),
    prisma.article.findMany({ where: { isPublished: true }, select: { id: true, slug: true, titleAr: true, titleEn: true } }),
  ]);
  const config = setting ? JSON.parse(setting.value) : {};
  let hasClientSecret=false, connected=false; try { hasClientSecret=Boolean(config.clientSecretEnc); connected=Boolean(config.refreshTokenEnc&&unseal(config.refreshTokenEnc)); } catch {}
  return NextResponse.json({ config: { customerId: config.customerId ?? "", managerId: config.managerId ?? "", cloudProjectId: config.cloudProjectId ?? "", clientId: config.clientId ?? "", hasClientSecret, connected }, drafts, articles });
}

export async function PUT(req: NextRequest) {
  const session = await admin();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const body = await req.json();
  const config = { customerId: safeCustomerId(body.customerId), managerId: safeCustomerId(body.managerId), cloudProjectId: String(body.cloudProjectId ?? "").trim().slice(0, 100), clientId: String(body.clientId ?? "").trim().slice(0, 200) };
  const previous = await prisma.setting.findUnique({ where: { key: SETTINGS_KEY } });
  const previousConfig = previous ? JSON.parse(previous.value) : {};
  const clientSecret=String(body.clientSecret??"").trim();
  const secure = clientSecret ? {clientSecretEnc:seal(clientSecret)} : {};
  await prisma.setting.upsert({ where: { key: SETTINGS_KEY }, update: { value: JSON.stringify({ ...previousConfig, ...config, ...secure }) }, create: { key: SETTINGS_KEY, value: JSON.stringify({ ...config, ...secure }) } });
  return NextResponse.json({ ok: true, config: {...config,hasClientSecret:Boolean(secure.clientSecretEnc||previousConfig.clientSecretEnc)} });
}

export async function PATCH(req: NextRequest) {
  if (!await admin()) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const { draftId, action } = await req.json();
  const draft = await prisma.adsCampaignDraft.findUnique({ where: { id: String(draftId ?? "") } });
  if (!draft) return NextResponse.json({ error: "الحملة غير موجودة" }, { status: 404 });
  const row = await prisma.setting.findUnique({ where: { key: SETTINGS_KEY } });
  const config = row ? JSON.parse(row.value) : {};
  if (action === "publish") {
    if (draft.googleCampaignId) return NextResponse.json({ error: "تم إرسال الحملة إلى Google مسبقًا." }, { status: 409 });
    if (!config.refreshTokenEnc || !config.clientId || !config.clientSecretEnc || !config.customerId) return NextResponse.json({ error: "أكمل الربط: OAuth Client ID/Secret وRefresh Token ورقم الحساب." }, { status: 400 });
    try {
      const tokenRes = await fetch("https://oauth2.googleapis.com/token", { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ client_id: config.clientId, client_secret: unseal(config.clientSecretEnc), refresh_token: unseal(config.refreshTokenEnc), grant_type: "refresh_token" }) });
      const tokenBody = await tokenRes.json();
      if (!tokenRes.ok) throw new Error(tokenBody.error_description || tokenBody.error || "OAuth refresh failed");
      const customer = config.customerId.replace(/\D/g, "");
      const headers: Record<string,string> = { Authorization: `Bearer ${tokenBody.access_token}`, "Content-Type": "application/json" };
      if (config.managerId) headers["login-customer-id"] = config.managerId.replace(/\D/g, "");
      const api = async (path: string, operations: unknown[]) => { const r = await fetch(`https://googleads.googleapis.com/v23/customers/${customer}/googleAds:mutate`, { method: "POST", headers, body: JSON.stringify({ mutateOperations: operations }) }); const j = await r.json(); if (!r.ok) throw new Error(JSON.stringify(j.error?.details?.[0]?.errors?.[0]?.message ?? j.error?.message ?? j)); return j.mutateOperationResponses ?? []; };
      const budgetOps = await api("", [{ campaignBudgetOperation: { create: { resourceName: `customers/${customer}/campaignBudgets/-1`, name: `${draft.name} Budget`, amountMicros: String(draft.dailyBudget * 1000000), deliveryMethod: "STANDARD", explicitlyShared: false } } }]);
      const budgetName = budgetOps[0]?.campaignBudgetResult?.resourceName;
      if (!budgetName) throw new Error("Google did not return a campaign budget resource.");
      const camp = await api("", [{ campaignOperation: { create: { resourceName: `customers/${customer}/campaigns/-2`, name: draft.name, advertisingChannelType: "SEARCH", status: "PAUSED", campaignBudget: budgetName, manualCpc: { enhancedCpcEnabled: false }, networkSettings: { targetGoogleSearch: true, targetSearchNetwork: false, targetContentNetwork: false, targetPartnerSearchNetwork: false } } } }]);
      const campaignName = camp[0]?.campaignResult?.resourceName;
      if (!campaignName) throw new Error("Google did not return a campaign resource.");
      const locations: string[] = JSON.parse(draft.countriesJson);
      const geoOps = locations.map(code=>({ campaignCriterionOperation: { create: { campaign: campaignName, location: { geoTargetConstant: `geoTargetConstants/${code === "SA" ? "2682" : "2887"}` } } } }));
      await api("", geoOps);
      const adGroup = await api("", [{ adGroupOperation: { create: { resourceName:`customers/${customer}/adGroups/-3`, name:`${draft.name} Ad Group`, campaign:campaignName, status:"ENABLED", type:"SEARCH_STANDARD", cpcBidMicros:String(1000000) } } }]);
      const adGroupName=adGroup[0]?.adGroupResult?.resourceName;
      const keyOps=JSON.parse(draft.keywordsJson).map((text:string,i:number)=>({ adGroupCriterionOperation:{create:{resourceName:`customers/${customer}/adGroupCriteria/${-4-i}`,adGroup:adGroupName,status:"ENABLED",keyword:{text,matchType:"PHRASE"}}}}));
      await api("",keyOps);
      const headlines=JSON.parse(draft.headlinesJson).map((text:string)=>({text:text.slice(0,30)}));
      const descriptions=JSON.parse(draft.descriptionsJson).map((text:string)=>({text:text.slice(0,90)}));
      await api("",[{adGroupAdOperation:{create:{adGroup:adGroupName,status:"ENABLED",ad:{finalUrls:[draft.finalUrl],responsiveSearchAd:{headlines,descriptions}}}}}]);
      await prisma.adsCampaignDraft.update({where:{id:draft.id},data:{status:"PAUSED_IN_GOOGLE",googleCampaignId:campaignName.split("/").at(-1),googleAdGroupId:adGroupName.split("/").at(-1),googleBudgetId:budgetName.split("/").at(-1)}});
      return NextResponse.json({ok:true,message:"أُنشئت الحملة متوقفة في Google Ads؛ فعّلها من حساب Google Ads بعد مراجعتها."});
    } catch (error) { console.error("Google Ads campaign publish:",error); return NextResponse.json({error:`فشل إنشاء الحملة في Google Ads: ${error instanceof Error?error.message:"خطأ غير معروف"}`},{status:502}); }
  }
  if (action === "enable" || action === "pause") {
    if (!draft.googleCampaignId || !config.refreshTokenEnc || !config.clientId || !config.clientSecretEnc || !config.customerId) return NextResponse.json({error:"الحملة غير مرتبطة أو إعدادات OAuth ناقصة."},{status:400});
    try { const token=await fetch("https://oauth2.googleapis.com/token",{method:"POST",headers:{"Content-Type":"application/x-www-form-urlencoded"},body:new URLSearchParams({client_id:config.clientId,client_secret:unseal(config.clientSecretEnc),refresh_token:unseal(config.refreshTokenEnc),grant_type:"refresh_token"})});const t=await token.json();if(!token.ok)throw new Error(t.error_description||t.error);const customer=config.customerId.replace(/\D/g,"");const headers:Record<string,string>={Authorization:`Bearer ${t.access_token}`,"Content-Type":"application/json"};if(config.managerId)headers["login-customer-id"]=config.managerId.replace(/\D/g,"");const status=action==="enable"?"ENABLED":"PAUSED";const r=await fetch(`https://googleads.googleapis.com/v23/customers/${customer}/googleAds:mutate`,{method:"POST",headers,body:JSON.stringify({mutateOperations:[{campaignOperation:{update:{resourceName:`customers/${customer}/campaigns/${draft.googleCampaignId}`,status},updateMask:"status"}}]})});const j=await r.json();if(!r.ok)throw new Error(j.error?.message||JSON.stringify(j));await prisma.adsCampaignDraft.update({where:{id:draft.id},data:{status:status==="ENABLED"?"ENABLED":"PAUSED_IN_GOOGLE"}});return NextResponse.json({ok:true,status});}catch(error){return NextResponse.json({error:`Google Ads: ${error instanceof Error?error.message:"فشل الطلب"}`},{status:502})}
  }
  return NextResponse.json({error:"إجراء غير معروف"},{status:400});
}

export async function POST(req: NextRequest) {
  if (!await admin()) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const body = await req.json();
  const name = String(body.name ?? "").trim();
  const finalUrl = String(body.finalUrl ?? "").trim();
  const dailyBudget = Math.floor(Number(body.dailyBudget));
  const selectedCountries = Array.isArray(body.countries) ? body.countries.filter((x: unknown) => typeof x === "string" && countries.has(x)) : [];
  const keywords = Array.isArray(body.keywords) ? body.keywords.map((x: unknown) => String(x).trim()).filter(Boolean).slice(0, 50) : [];
  const headlines = Array.isArray(body.headlines) ? body.headlines.map((x: unknown) => String(x).trim()).filter(Boolean).slice(0, 15) : [];
  const descriptions = Array.isArray(body.descriptions) ? body.descriptions.map((x: unknown) => String(x).trim()).filter(Boolean).slice(0, 4) : [];
  let validUrl = false;
  try { const url = new URL(finalUrl); validUrl = url.protocol === "https:"; } catch {}
  if (name.length < 3 || name.length > 100 || !validUrl || dailyBudget < 1 || selectedCountries.length === 0 || keywords.length < 1 || headlines.length < 3 || descriptions.length < 2) return NextResponse.json({ error: "أكمل الحقول المطلوبة: رابط HTTPS، ميزانية يومية، دولة، كلمة مفتاحية، 3 عناوين ووصفيْن على الأقل." }, { status: 400 });
  const articleId = body.articleId ? String(body.articleId) : null;
  if (articleId && !(await prisma.article.findFirst({ where: { id: articleId, isPublished: true } }))) return NextResponse.json({ error: "المقال المحدد غير منشور أو غير موجود." }, { status: 400 });
  const draft = await prisma.adsCampaignDraft.create({ data: { name, finalUrl, articleId, dailyBudget, countriesJson: JSON.stringify([...new Set(selectedCountries)]), keywordsJson: JSON.stringify(keywords), headlinesJson: JSON.stringify(headlines), descriptionsJson: JSON.stringify(descriptions) } });
  return NextResponse.json({ draft }, { status: 201 });
}
