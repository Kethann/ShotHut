import "server-only";

function required(name: string): string {
  const v = process.env[name];
  if (!v) throw new Error(`Missing required environment variable ${name}`);
  return v;
}

export const serverEnv = {
  get supabaseUrl() { return required("NEXT_PUBLIC_SUPABASE_URL"); },
  get supabaseAnonKey() { return required("NEXT_PUBLIC_SUPABASE_ANON_KEY"); },
  get supabaseServiceKey() { return required("SUPABASE_SERVICE_ROLE_KEY"); },
  get databaseUrl() { return required("DATABASE_URL"); },
  get r2AccountId() { return required("R2_ACCOUNT_ID"); },
  get r2AccessKeyId() { return required("R2_ACCESS_KEY_ID"); },
  get r2SecretAccessKey() { return required("R2_SECRET_ACCESS_KEY"); },
  get r2Bucket() { return required("R2_BUCKET"); },
  get r2PublicBase() { return required("NEXT_PUBLIC_R2_PUBLIC_BASE").replace(/\/$/, ""); },
  get razorpayKeyId() { return required("NEXT_PUBLIC_RAZORPAY_KEY_ID"); },
  get razorpayKeySecret() { return required("RAZORPAY_KEY_SECRET"); },
  get razorpayWebhookSecret() { return required("RAZORPAY_WEBHOOK_SECRET"); },
  get cronSecret() { return required("CRON_SECRET"); },
};
