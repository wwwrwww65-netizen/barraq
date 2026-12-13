export interface AppDownloadConfig {
  downloadUrl: string;
  version: string;
  platform: string;
  fileSize: string;
  releaseNotesAr: string;
  releaseNotesEn: string;
  enabled: boolean;
}

export const DEFAULT_DOWNLOAD_CONFIG: AppDownloadConfig = {
  downloadUrl: "/downloads/MisterSmart-Setup.exe",
  version: "1.0.0",
  platform: "Windows 10 / 11",
  fileSize: "",
  releaseNotesAr: "نسخة تجريبية مجانية لمدة 7 أيام — جميع المميزات والوحدات مفتوحة بالكامل.",
  releaseNotesEn: "7-Day Free Trial — All 16 modules & features unlocked.",
  enabled: true,
};
