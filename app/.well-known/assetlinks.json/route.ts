/** Android App Links verification: QR / share links open in the app (paths are listed in the app's manifest). */
// Read at request time: the key fingerprints / team id are usually set on the live server, not at build time.
export const dynamic = "force-dynamic";

export function GET() {
  const pkg = process.env.ANDROID_PACKAGE || "com.shothut.app";
  const certs = (process.env.ANDROID_SHA256_CERT ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  const body = certs.length
    ? [{ relation: ["delegate_permission/common.handle_all_urls"], target: { namespace: "android_app", package_name: pkg, sha256_cert_fingerprints: certs } }]
    : [];
  return Response.json(body, { headers: { "Cache-Control": "public, max-age=3600" } });
}
