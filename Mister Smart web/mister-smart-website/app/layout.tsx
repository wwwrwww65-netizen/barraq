import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "MISTER SMART — الموقع الرسمي والتجاري",
  description: "الحلول البرمجية والخدمات الرقمية وبوابة العملاء والمسوقين من MISTER SMART.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return children;
}
