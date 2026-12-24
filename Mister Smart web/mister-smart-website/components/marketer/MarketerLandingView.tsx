"use client";

import { useEffect, useState } from "react";
import { ArrowLeft, ArrowRight, Sparkles, CheckCircle2 } from "lucide-react";
import {
  DEFAULT_MARKETER_LANDING_CONFIG,
  type MarketerLandingConfig,
} from "@/lib/marketer-landing-config";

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
}: {
  locale: "ar" | "en";
  onJoinClick: () => void;
  initialConfig?: MarketerLandingConfig;
}) {
  const isAr = locale === "ar";
  const [config, setConfig] = useState<MarketerLandingConfig>(
    initialConfig || DEFAULT_MARKETER_LANDING_CONFIG
  );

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
