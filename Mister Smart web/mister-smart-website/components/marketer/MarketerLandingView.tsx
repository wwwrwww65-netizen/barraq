"use client";

import { useEffect, useState } from "react";
import { ArrowLeft, ArrowRight, Sparkles, CheckCircle2, Users, Crown } from "lucide-react";
import {
  DEFAULT_MARKETER_LANDING_CONFIG,
  type MarketerLandingConfig,
} from "@/lib/marketer-landing-config";
import {
  DEFAULT_SUB_AFFILIATE_CONFIG,
  getSubAffiliateRenewalRate,
  type SubAffiliateConfig,
} from "@/lib/commissions-config";

interface SectionBlock {
  title: string;
  lines: string[];
}

function parseContent(raw: string): { heroTitle: string; heroLines: string[]; sections: SectionBlock[] } {
  const lines = raw.split(/\r?\n/);
  let heroTitle = "";
  const heroLines: string[] = [];
  const sections: SectionBlock[] = [];
  let current: SectionBlock | null = null;

  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed) continue;

    if (trimmed.startsWith("# ")) {
      heroTitle = trimmed.slice(2).trim();
      continue;
    }

    if (trimmed.startsWith("## ")) {
      if (current) sections.push(current);
      current = { title: trimmed.slice(3).trim(), lines: [] };
      continue;
    }

    if (current) {
      current.lines.push(trimmed);
    } else {
      heroLines.push(trimmed);
    }
  }

  if (current) sections.push(current);
  return { heroTitle, heroLines, sections };
}

export function MarketerLandingView({
  locale,
  onJoinClick,
  initialConfig,
  subAffiliateConfig,
  sponsorName,
}: {
  locale: "ar" | "en";
  onJoinClick: () => void;
  initialConfig?: MarketerLandingConfig;
  subAffiliateConfig?: SubAffiliateConfig;
  sponsorName?: string | null;
}) {
  const isAr = locale === "ar";
  const [config, setConfig] = useState<MarketerLandingConfig>(
    initialConfig || DEFAULT_MARKETER_LANDING_CONFIG
  );
  const subCfg = subAffiliateConfig || DEFAULT_SUB_AFFILIATE_CONFIG;

  useEffect(() => {
    if (initialConfig) return;
    fetch("/api/admin/marketer-landing")
      .then((r) => r.json())
      .then((d) => {
        if (d?.config) setConfig(d.config);
      })
      .catch(() => {});
  }, [initialConfig]);

  const content = isAr ? config.arContent : config.enContent;
  const ctaLabel = isAr ? config.arCtaLabel : config.enCtaLabel;
  const { heroTitle, heroLines, sections } = parseContent(content);
  const ArrowIcon = isAr ? ArrowLeft : ArrowRight;

  function renderLine(line: string, idx: number) {
    if (line.startsWith("### ")) {
      return (
        <h3
          key={idx}
          className="text-lg font-extrabold text-purple-800 dark:text-cyan-300 pt-3 pb-1"
        >
          {line.slice(4).trim()}
        </h3>
      );
    }

    const ctaMatch = line.match(/^\[(.+)\]$/);
    if (ctaMatch) {
      return (
        <div key={idx} className="pt-3">
          <button
            type="button"
            onClick={onJoinClick}
            className="inline-flex items-center gap-2 rounded-xl btn-brand-gradient text-white font-bold px-6 py-3 text-sm shadow-lg shadow-purple-600/20 hover:opacity-95 transition"
          >
            <span>{ctaMatch[1]}</span>
            <ArrowIcon className="h-4 w-4" />
          </button>
        </div>
      );
    }

    const isNumbered = /^\d+\.\s+/.test(line);
    if (isNumbered) {
      return (
        <div
          key={idx}
          className="flex items-start gap-2.5 rounded-xl bg-slate-50/80 dark:bg-white/[0.03] border border-slate-200/70 dark:border-white/10 px-4 py-3 text-sm font-semibold text-slate-900 dark:text-slate-100"
        >
          <CheckCircle2 className="h-4 w-4 text-emerald-500 shrink-0 mt-0.5" />
          <span>{line}</span>
        </div>
      );
    }

    return (
      <p key={idx} className="text-sm sm:text-base leading-relaxed text-slate-700 dark:text-slate-300">
        {line}
      </p>
    );
  }

  return (
    <section className="mx-auto max-w-5xl px-4 sm:px-6 lg:px-8 py-12 space-y-8">
      {/* Invited-By Partner Banner */}
      {sponsorName && (
        <div className="rounded-2xl border border-emerald-400/50 bg-emerald-50/80 dark:bg-emerald-950/30 px-5 py-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="h-10 w-10 rounded-xl bg-emerald-600 text-white flex items-center justify-center shrink-0">
              <Users className="h-5 w-5" />
            </div>
            <div>
              <p className="text-xs font-bold text-emerald-800 dark:text-emerald-300">
                {isAr ? "دعوة خاصة للانضمام إلى فريق المسوقين" : "Personal Partner Team Invitation"}
              </p>
              <p className="text-sm font-extrabold text-slate-950 dark:text-white">
                {isAr
                  ? `تمت دعوتك عبر شريك النجاح: ${sponsorName}`
                  : `You were invited by success partner: ${sponsorName}`}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onJoinClick}
            className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-bold px-4 py-2 text-xs shadow-sm transition"
          >
            <span>{isAr ? "أكمل التسجيل الآن" : "Join Now"}</span>
            <ArrowIcon className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* Hero Card */}
      <div className="relative overflow-hidden rounded-3xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#0B1026] p-8 sm:p-10 shadow-xl">
        <div className="inline-flex items-center gap-2 rounded-full bg-purple-100 dark:bg-cyan-500/10 px-3.5 py-1 text-xs font-bold text-purple-800 dark:text-cyan-300 mb-4">
          <Sparkles className="h-3.5 w-3.5" />
          <span>{isAr ? "برنامج شركاء النجاح" : "Partner & Affiliate Program"}</span>
        </div>

        {heroTitle && (
          <h1 className="text-2xl sm:text-4xl font-black text-slate-950 dark:text-white leading-tight mb-5">
            {heroTitle}
          </h1>
        )}

        <div className="space-y-3">{heroLines.map((line, i) => renderLine(line, i))}</div>
      </div>

      {/* Content Sections */}
      <div className="space-y-6">
        {sections.map((sec, sIdx) => (
          <div
            key={sIdx}
            className="rounded-3xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#0B1026] p-6 sm:p-8 space-y-4 shadow-sm"
          >
            <h2 className="text-xl sm:text-2xl font-extrabold text-slate-950 dark:text-white border-b border-slate-200/80 dark:border-white/10 pb-3">
              {sec.title}
            </h2>
            <div className="space-y-3">{sec.lines.map((line, lIdx) => renderLine(line, lIdx))}</div>
          </div>
        ))}
      </div>

      {/* Dynamic Tier-2 Sub-Affiliate Team Leader Highlight */}
      {subCfg.enabled && (
        <div className="relative overflow-hidden rounded-3xl border border-amber-400/50 dark:border-amber-400/30 bg-gradient-to-br from-amber-50/90 via-white to-purple-50/70 dark:from-[#17142B] dark:via-[#0B1026] dark:to-[#0C1B2E] p-6 sm:p-8 shadow-md space-y-4">
          <div className="flex flex-wrap items-center gap-2.5">
            <span className="inline-flex items-center gap-1.5 rounded-full bg-amber-500/15 text-amber-800 dark:text-amber-300 px-3.5 py-1 text-xs font-extrabold">
              <Crown className="h-3.5 w-3.5" />
              {isAr ? "برنامج قيادة فريق المسوقين (المستوى الثاني)" : "Team Leader Sub-Affiliate Program (Tier-2)"}
            </span>
          </div>
          <h2 className="text-xl sm:text-2xl font-black text-slate-950 dark:text-white">
            {isAr
              ? `ابنِ فريقك من ${subCfg.minActiveMarketers} مسوقين فأكثر واحصل على عمولة إضافية ${subCfg.commissionRate}% تلقائياً!`
              : `Recruit ${subCfg.minActiveMarketers}+ Active Marketers & Earn an Extra ${subCfg.commissionRate}% Team Override!`}
          </h2>
          <p className="text-sm sm:text-base text-slate-700 dark:text-slate-300 leading-relaxed">
            {isAr
              ? `بمجرد انضمام ${subCfg.minActiveMarketers} مسوقين معتمدين عبر رابط دعوتك الخاص، يُفعّل لك تلقائياً مستوى «قائد فريق» وتحصل على ${subCfg.commissionRate}% ${subCfg.calculationBase === "SUB_COMMISSION" ? "من عمولات فريقك" : "من قيمة كل اشتراك يبيعه فريقك"} كمكافأة منفصلة من الشركة دون أن يُخصم دولار واحد من عمولة المسوقين في فريقك${subCfg.applyOnRenewals ? ` — وتشمل التجديدات أيضاً بنسبة ${getSubAffiliateRenewalRate(subCfg)}%` : ""}.`
              : `Once ${subCfg.minActiveMarketers} approved marketers join through your team invite link, you automatically unlock Team Leader status and earn ${subCfg.commissionRate}% ${subCfg.calculationBase === "SUB_COMMISSION" ? "of your team's earned commissions" : "of every subscription sold by your team"} as a separate company bonus—without reducing your team's payouts${subCfg.applyOnRenewals ? `, including ${getSubAffiliateRenewalRate(subCfg)}% on recurring renewals` : ""}.`}
          </p>
        </div>
      )}

      {/* Bottom Primary CTA */}
      <div className="rounded-3xl border border-purple-200 dark:border-cyan-500/20 bg-gradient-to-br from-purple-50 to-cyan-50/60 dark:from-[#111936] dark:to-[#0B1026] p-8 text-center space-y-4">
        <h3 className="text-xl sm:text-2xl font-black text-slate-950 dark:text-white">
          {isAr ? "جاهز للبدء كشريك نجاح؟" : "Ready to become a success partner?"}
        </h3>
        <p className="text-sm text-slate-600 dark:text-slate-300 max-w-xl mx-auto">
          {isAr
            ? "انتقل الآن إلى صفحة تسجيل الدخول أو إنشاء حساب مسوق جديد للبدء فوراً."
            : "Proceed to sign in or create your marketer account to get started immediately."}
        </p>
        <button
          type="button"
          onClick={onJoinClick}
          className="inline-flex items-center justify-center gap-2 rounded-2xl btn-brand-gradient text-white font-extrabold px-10 py-4 text-base shadow-xl shadow-purple-600/25 hover:opacity-95 transition"
        >
          <span>{ctaLabel}</span>
          <ArrowIcon className="h-5 w-5" />
        </button>
      </div>
    </section>
  );
}
