import { NextResponse, type NextRequest } from "next/server";

/**
 * "Consultar planta sin iniciar sesión": goes to the map (or ?next=) without a user. Viewing is
 * open; writes still need a login. Reached from the login page, so the proxy lets the next page
 * load through (same-origin).
 */
export function GET(request: NextRequest) {
  const raw = request.nextUrl.searchParams.get("next") ?? "/";
  const next = raw.startsWith("/") && !raw.startsWith("//") ? raw : "/";
  // relative Location: the server sees its own bind address (0.0.0.0), not the one the PC used
  return new NextResponse(null, { status: 303, headers: { Location: next } });
}
