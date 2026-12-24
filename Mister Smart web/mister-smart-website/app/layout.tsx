import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "مستر سمارت | أفضل برنامج كاشير للمطاعم والكافيهات POS و ERP",
  description:
    "أفضل برنامج كاشير ونقاط بيع POS ومحاسبة ERP للمطاعم والكافيهات والمتاجر. يعمل بدون نت، شاشة مطبخ KDS، مخزون، وفوترة ZATCA المرحلة الثانية.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return children;
}
