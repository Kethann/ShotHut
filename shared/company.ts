/**
 * Your business details, shown on the Privacy, Terms, Refund, Contact and Pricing pages.
 * Set them in .env.local (see .env.example). Razorpay checks these pages before approving live payments,
 * so every value marked "required" must be real before you apply.
 */
const env = (v: string | undefined, fallback: string) => (v && v.trim() ? v.trim() : fallback);

export const COMPANY = {
  /** Product name customers see. */
  brand: env(process.env.NEXT_PUBLIC_COMPANY_BRAND, "ShotHut"),
  /** Required. Your registered name, e.g. "Ravi Kumar (proprietor of ShotHut)" or "ShotHut Pvt Ltd". */
  legalName: env(process.env.NEXT_PUBLIC_COMPANY_LEGAL_NAME, "[Your registered business name]"),
  /** Required. Full postal address. */
  address: env(process.env.NEXT_PUBLIC_COMPANY_ADDRESS, "[Street, City, State, PIN code, India]"),
  /** Required. Support email. */
  email: env(process.env.NEXT_PUBLIC_COMPANY_EMAIL, "support@example.com"),
  /** Required. Support phone with country code. */
  phone: env(process.env.NEXT_PUBLIC_COMPANY_PHONE, "+91 00000 00000"),
  /** Optional. Leave empty if not GST-registered. */
  gstin: env(process.env.NEXT_PUBLIC_COMPANY_GSTIN, ""),
  /** Grievance Officer under the DPDP Act / IT Rules — can be you. */
  grievanceOfficer: env(process.env.NEXT_PUBLIC_COMPANY_GRIEVANCE_OFFICER, "[Name of grievance officer]"),
  /** City whose courts handle disputes. */
  jurisdiction: env(process.env.NEXT_PUBLIC_COMPANY_JURISDICTION, "[Your city]"),
  /** Support hours. */
  hours: env(process.env.NEXT_PUBLIC_COMPANY_HOURS, "Mon–Sat, 10:00–19:00 IST"),
  /** Date the legal pages last changed. Update it whenever you edit them. */
  policyDate: env(process.env.NEXT_PUBLIC_COMPANY_POLICY_DATE, "5 December 2026"),
} as const;

/** A detail as it may be shown to visitors: empty while it is still a placeholder ("[…]", example.com, 00000). */
export function shown(v: string): string {
  return v.startsWith("[") || v.endsWith("example.com") || v.includes("00000") ? "" : v;
}

/** True while any required detail is still a placeholder — shown as a warning on the legal pages. */
export const COMPANY_INCOMPLETE =
  COMPANY.legalName.startsWith("[") || COMPANY.address.startsWith("[") || COMPANY.email === "support@example.com" || COMPANY.phone.includes("00000");
