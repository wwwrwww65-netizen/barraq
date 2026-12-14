"use client";

import { useEffect, useState } from "react";
import { Download } from "lucide-react";
import { DEFAULT_DOWNLOAD_CONFIG, type AppDownloadConfig } from "@/lib/download-config";

export function DownloadButton({
  locale,
  initialConfig,
}: {
  locale: "ar" | "en";
  initialConfig?: AppDownloadConfig;
}) {
  const isAr = locale === "ar";
  const [config, setConfig] = useState<AppDownloadConfig>(initialConfig || DEFAULT_DOWNLOAD_CONFIG);

  useEffect(() => {
    if (initialConfig) {
      setConfig(initialConfig);
      return;
    }
    fetch("/api/public/download")
      .then((r) => r.json())
      .then((d) => {
        if (d?.config) setConfig(d.config);
      })
      .catch(() => {});
  }, [initialConfig]);

  if (!config.enabled || !config.downloadUrl) return null;

  const isExternal = config.downloadUrl.startsWith("http");
  const href = isExternal ? config.downloadUrl : "/api/public/download-file";

  return (
    <a
      href={href}
      data-analytics-download="1"
      download={!isExternal ? true : undefined}
      target={isExternal ? "_blank" : undefined}
      rel={isExternal ? "noopener noreferrer" : undefined}
      className="inline-flex items-center gap-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-bold px-7 py-3.5 shadow-lg shadow-emerald-600/25 transition-all"
    >
      <Download className="h-5 w-5" />
      <span>
        {isAr
          ? `تحميل مستر سمارت (v${config.version}) — تجربة 7 أيام مجانية`
          : `Download MISTER SMART (v${config.version}) — 7-Day Free Trial`}
      </span>
    </a>
  );
}
