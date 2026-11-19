import Image from "next/image";
import Link from "next/link";

const NAV = [
  { href: "/", label: "Mapa" },
  { href: "/produccion", label: "Producción" },
  { href: "/historial", label: "Historial" },
  { href: "/estadisticas", label: "Estadísticas" },
  { href: "/planeador", label: "Planeador" },
] as const;

/** Top bar shared by every screen: logo and the screens' tabs. */
export function Header({ active }: { active: (typeof NAV)[number]["href"] }) {
  return (
    <header className="flex h-12 items-center gap-6 bg-brand px-3">
      {/* Official logo, light version for the dark header (original 552 × 122). */}
      <Image
        src="/brand/orion-castings-light.png"
        alt="Orion Castings"
        width={552}
        height={122}
        priority
        className="h-8 w-auto"
      />
      <nav className="flex h-full items-stretch gap-1">
        {NAV.map((n) => (
          <Link
            key={n.href}
            href={n.href}
            aria-current={n.href === active ? "page" : undefined}
            className={`flex items-center border-b-4 px-3 text-sm font-bold text-brand-ink ${
              n.href === active ? "border-white" : "border-transparent opacity-75 hover:opacity-100"
            }`}
          >
            {n.label}
          </Link>
        ))}
      </nav>
    </header>
  );
}
