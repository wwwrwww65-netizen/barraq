export interface SiteContactInfo {
  whatsappNumber: string; // digits only e.g. 967777310606
  whatsappDisplay: string;
  phoneNumber: string; // e.g. +967777310606
  phoneDisplay: string;
  email: string;
}

export const DEFAULT_CONTACT_INFO: SiteContactInfo = {
  whatsappNumber: "966534143859",
  whatsappDisplay: "+966 534 143 859",
  phoneNumber: "+966534143859",
  phoneDisplay: "+966 534 143 859",
  email: "info@basmasoft.com",
};

export function buildWhatsappUrl(digits: string): string {
  const clean = digits.replace(/[^\d]/g, "");
  return `https://wa.me/${clean || "967777310606"}`;
}
