import { NextResponse, type NextRequest } from "next/server";

/**
 * Argos ALWAYS opens at the login (plant request, 2026-11-30): every time a screen is ENTERED from
 * outside the app — address bar, bookmark, new tab, browser start, a link from elsewhere — it goes
 * to /entrar (and comes back after it), with or without a session. Moving inside the app (tabs,
 * buttons, "Continuar", the consult button, the 15 s refreshes) is never stopped.
 *
 * "From outside" = a page load whose Sec-Fetch-Site is not same-origin (or, in a browser without
 * it, whose Referer is not this site). Only routing: whether a session is VALID is still checked by
 * the pages and every API route (src/auth/session.ts).
 */
export function proxy(request: NextRequest) {
  const { headers, nextUrl } = request;
  const host = headers.get("host") ?? nextUrl.host;
  const mode = headers.get("sec-fetch-mode");
  // only full page loads; client navigations, prefetches and server actions are fetches
  const pageLoad = request.method === "GET" && (mode ? mode === "navigate" : !headers.has("rsc"));
  if (!pageLoad) return NextResponse.next();
  const site = headers.get("sec-fetch-site");
  const referer = headers.get("referer");
  const inApp = site ? site === "same-origin" : !!referer && new URL(referer).host === host;
  if (inApp) return NextResponse.next();
  const back =
    nextUrl.pathname === "/" ? "" : `?next=${encodeURIComponent(nextUrl.pathname + nextUrl.search)}`;
  // Proxy redirects must be absolute: built from the address the browser used (Host header:
  // localhost or the plant IP), not the server's own bind address (0.0.0.0).
  return NextResponse.redirect(new URL(`/entrar${back}`, `${nextUrl.protocol}//${host}`));
}

export const config = {
  // screens only: not the login itself, the APIs, Next's files or anything with an extension
  // (images, icons, the blueprint, fonts)
  matcher: ["/((?!entrar|api|_next|.*\\..*).*)"],
};
