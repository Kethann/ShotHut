import { NextResponse, type NextRequest } from "next/server";
import { createServerClient, type CookieOptions } from "@supabase/ssr";
import { localSecret, SESSION_COOKIE, verifyToken } from "@/backend/auth/session-token";
import { authCookieOptions, REMEMBER_COOKIE } from "@/shared/auth-persistence";

const ROOT = (process.env.NEXT_PUBLIC_ROOT_DOMAIN ?? "localhost").toLowerCase();
const IS_LOCAL = process.env.NEXT_PUBLIC_APP_MODE !== "cloud";

// ShotHut's own addresses show the public home page. Hosting addresses (Vercel, Cloudflare Pages and Workers) are
// always ShotHut's own: a studio's white-label domain is never one of them.
function isPlatformHost(host: string): boolean {
  const h = host.split(":")[0]!.toLowerCase();
  return (
    h === ROOT ||
    h === `www.${ROOT}` ||
    h === "localhost" ||
    h === "127.0.0.1" ||
    h.endsWith(".vercel.app") ||
    h.endsWith(".pages.dev") ||
    h.endsWith(".workers.dev")
  );
}

function toLogin(req: NextRequest, path: string) {
  const url = req.nextUrl.clone();
  url.pathname = "/login";
  url.search = `?next=${encodeURIComponent(path)}`;
  return NextResponse.redirect(url);
}

export async function middleware(req: NextRequest) {
  const path = req.nextUrl.pathname;

  // A studio's own (sub)domain opens straight into its white-labelled portal.
  if (path === "/" && !isPlatformHost(req.headers.get("host") ?? "")) {
    const url = req.nextUrl.clone();
    url.pathname = "/studio";
    return NextResponse.redirect(url);
  }

  const guarded = path.startsWith("/studio") || path.startsWith("/super-admin");
  if (!guarded) return NextResponse.next();

  if (IS_LOCAL) {
    const ok = await verifyToken(req.cookies.get(SESSION_COOKIE)?.value, localSecret());
    return ok ? NextResponse.next() : toLogin(req, path);
  }

  let res = NextResponse.next();
  const supabase = createServerClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, {
    cookies: {
      getAll: () => req.cookies.getAll(),
      setAll: (list: { name: string; value: string; options: CookieOptions }[]) => {
        for (const { name, value } of list) req.cookies.set(name, value);
        res = NextResponse.next({ request: req });
        const remember = req.cookies.get(REMEMBER_COOKIE)?.value === "1";
        for (const { name, value, options } of list) res.cookies.set(name, value, authCookieOptions(options, remember));
      },
    },
  });
  const { data } = await supabase.auth.getUser();
  return data.user ? res : toLogin(req, path);
}

export const config = {
  matcher: ["/", "/studio/:path*", "/super-admin/:path*"],
};
