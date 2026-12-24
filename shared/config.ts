/** "local" = PGlite + disk storage + mock payments + local logins. "cloud" = Supabase + R2 + Razorpay. */
export const APP_MODE: "local" | "cloud" = process.env.NEXT_PUBLIC_APP_MODE === "cloud" ? "cloud" : "local";
export const IS_LOCAL = APP_MODE === "local";
export const PAYMENTS_MODE: "mock" | "razorpay" =
  process.env.NEXT_PUBLIC_PAYMENTS_MODE === "razorpay" ? "razorpay" : IS_LOCAL ? "mock" : "razorpay";
