import { CalendarRange, ChartNoAxesCombined, Factory, History, LogIn, LogOut, Map } from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import { logoutAction } from "@/app/entrar/actions";
import { ROLE_LABELS } from "@/auth/permissions";
import { currentUser } from "@/auth/session";

const NAV = [
  { href: "/", label: "Mapa", icon: Map },
  { href: "/produccion", label: "Producción", icon: Factory },
  { href: "/historial", label: "Historial", icon: History },
  { href: "/estadisticas", label: "Estadísticas", icon: ChartNoAxesCombined },
  { href: "/planeador", label: "Planeador", icon: CalendarRange },
] as const;

const pill =
  "inline-flex items-center gap-1.5 rounded-control border border-white/35 px-2.5 py-1 text-sm font-semibold text-white transition-colors duration-150 hover:bg-white/10 active:bg-white/15 focus-visible:outline-white";

/**
 * Top bar shared by every screen: Orion Castings (corporate, dominant) | Argos, the screens' tabs
 * and who is signed in (or "Entrar"). Below xl the Argos logotype gives way to its isotype.
 */
export async function Header({ active }: { active: (typeof NAV)[number]["href"] }) {
  const user = await currentUser();
  return (
    <header className="sticky top-0 z-40 flex h-14 shrink-0 items-center gap-5 bg-brand px-4">
      {/* mr-3: ~12 px more air between the brand block and the tabs (total 32 px) */}
      <Link
        href="/"
        aria-label="Argos · Orion Castings, ir al mapa"
        className="mr-3 flex items-center gap-4 rounded-control focus-visible:outline-white"
      >
        {/* The plant's official logo, light version (original 552 × 122). */}
        <Image
          src="/brand/orion-castings-light.png"
          alt="Orion Castings"
          width={552}
          height={122}
          priority
          className="h-8 w-auto"
        />
        <span aria-hidden className="h-7 w-px bg-white/25" />
        {/* Argos, light versions for the dark bar: white letters, blue accents kept. */}
        <Image
          src="/brand/argos-logo-light.png"
          alt="Argos"
          width={1582}
          height={273}
          priority
          className="hidden h-[22px] w-auto xl:block"
        />
        <Image
          src="/brand/argos-isotype-light.png"
          alt="Argos"
          width={1196}
          height={462}
          priority
          className="h-6 w-auto xl:hidden"
        />
      </Link>
      <nav className="flex h-full items-stretch gap-0.5" aria-label="Pantallas">
        {NAV.map((n) => {
          const on = n.href === active;
          const Icon = n.icon;
          return (
            <Link
              key={n.href}
              href={n.href}
              aria-current={on ? "page" : undefined}
              className={`flex items-center gap-1.5 border-b-[3px] px-3 text-sm font-semibold transition-colors duration-150 focus-visible:bg-white/10 focus-visible:text-white focus-visible:outline-white focus-visible:-outline-offset-2 ${
                on
                  ? "border-nav-active bg-white/10 text-white"
                  : "border-transparent text-nav-muted hover:bg-white/5 hover:text-white active:bg-white/15"
              }`}
            >
              <Icon size={16} aria-hidden className="shrink-0" />
              <span>{n.label}</span>
            </Link>
          );
        })}
      </nav>
      <div className="ml-auto flex items-center gap-3 text-sm text-white">
        {user ? (
          <>
            <span className="hidden text-right leading-tight lg:block">
              <span className="block font-semibold">{user.displayName}</span>
              <span className="block text-xs text-nav-muted">{ROLE_LABELS[user.role] ?? user.role}</span>
            </span>
            <form action={logoutAction}>
              <button type="submit" className={pill} title={`Salir (${user.displayName})`}>
                <LogOut size={15} aria-hidden />
                Salir
              </button>
            </form>
          </>
        ) : (
          <Link href={`/entrar?next=${active}`} className={pill}>
            <LogIn size={15} aria-hidden />
            Entrar
          </Link>
        )}
      </div>
    </header>
  );
}
