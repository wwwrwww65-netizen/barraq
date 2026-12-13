export interface SiteContactInfo {
  whatsappNumber: string; // digits only e.g. 967777310606
  whatsappDisplay: string;
  phoneNumber: string; // e.g. +967777310606
  phoneDisplay: string;
  email: string;
}

export const DEFAULT_CONTACT_INFO: SiteContactInfo = {
  whatsappNumber: "967777310606",
  whatsappDisplay: "+967 777 310 606",
  phoneNumber: "+967777310606",
  phoneDisplay: "+967 777 310 606",
  email: "",
};

export function buildWhatsappUrl(digits: string): string {
  const clean = digits.replace(/[^\d]/g, "");
  return `https://wa.me/${clean || "967777310606"}`;
}
