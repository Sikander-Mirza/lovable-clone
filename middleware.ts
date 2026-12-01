import { NextResponse, type NextRequest } from "next/server";
import { parseSubdomain } from "@/lib/subdomain";

// A request for <name>.<root domain> shows the published site called <name>; everything else is the
// normal app. Static files, the API and Next internals are never rewritten.
export function middleware(req: NextRequest) {
  const sub = parseSubdomain(req.headers.get("host"), process.env.NEXT_PUBLIC_ROOT_DOMAIN);
  if (!sub) return NextResponse.next();
  const url = req.nextUrl.clone();
  url.pathname = `/sites/${sub}`;
  return NextResponse.rewrite(url);
}

export const config = {
  matcher: ["/((?!_next/|api/|favicon\.ico|robots\.txt|sitemap\.xml).*)"],
};
