import { ArrowRight, LogOut } from "lucide-react";
import Image from "next/image";
import { ROLE_LABELS } from "@/auth/permissions";
import { currentUser } from "@/auth/session";
import { btnPrimary, btnSecondary } from "@/ui/kit";
import { logoutAction } from "./actions";
import { LoginForm } from "./login-form";

/**
 * Login with the Atlas user. Only needed to change data: viewing is open. ?next= returns there.
 * Split screen: identity + the plant as a blueprint (left, a static SVG generated from the official
 * plan by scripts/make-login-blueprint.mts: no map code, no live data) and the form (right).
 */
export const metadata = { title: "Iniciar sesión · Argos" };

export default async function LoginPage({ searchParams }: PageProps<"/entrar">) {
  const { next } = await searchParams;
  const target = typeof next === "string" && next.startsWith("/") && !next.startsWith("//") ? next : "/";
  // Argos always opens here (src/proxy.ts): with a session open, offer to continue instead of
  // jumping on (a redirect from here would be sent back by the proxy).
  const user = await currentUser();
  return (
    <main className="flex min-h-dvh flex-1 flex-col md:grid md:h-dvh md:grid-cols-[50%_50%] lg:grid-cols-[55%_45%]">
      {/* identity panel: a compact navy strip on phones, the blueprint from md up */}
      <section
        className="relative flex flex-col bg-brand px-6 py-5 text-white md:min-h-0 md:px-10 md:py-10 xl:px-12 xl:py-12"
        style={{
          // engineering-sheet grid, white at 4 %
          backgroundImage:
            "linear-gradient(rgb(255 255 255 / 0.04) 1px, transparent 1px), linear-gradient(90deg, rgb(255 255 255 / 0.04) 1px, transparent 1px)",
          backgroundSize: "36px 36px",
        }}
      >
        <Image
          src="/brand/orion-castings-light.png"
          alt="Orion Castings"
          width={552}
          height={122}
          priority
          className="h-auto w-[132px] md:w-[168px]"
        />
        <div className="hidden min-h-0 flex-1 items-center justify-center py-8 md:flex short:py-5">
          {/* decorative: the real plant, drawn as a blueprint */}
          {/* eslint-disable-next-line @next/next/no-img-element -- static SVG, no optimization needed */}
          <img
            src="/brand/plant-blueprint.svg"
            alt=""
            aria-hidden
            className="max-h-full w-[88%] object-contain xl:w-[80%]"
          />
        </div>
        <div className="hidden md:block">
          <h2 className="max-w-[34rem] text-3xl leading-tight font-bold text-balance lg:text-[2.5rem]">
            Inteligencia industrial en tiempo real.
          </h2>
          <p className="mt-3 max-w-[480px] text-base leading-relaxed text-on-brand-muted">
            Una visión digital de nuestra planta, desde la producción hasta la planificación.
          </p>
          <p className="mt-8 text-xs font-medium tracking-wide text-blueprint-outline xl:mt-10">
            ARGOS · Industrial Digital Twin
          </p>
        </div>
      </section>

      {/* form panel */}
      <section className="flex flex-1 flex-col bg-panel px-6 md:min-h-0 md:px-10">
        <div className="flex flex-1 items-center justify-center py-10 short:py-5">
          <div className="login-in w-full max-w-[420px]">
            {/* "ARGOS by Orion Castings": the signature hangs from the logotype's right edge */}
            <h1 className="mb-8 inline-flex flex-col items-end short:mb-5">
              <Image
                src="/brand/argos-logo.png"
                alt="Argos"
                width={1582}
                height={273}
                priority
                className="h-auto w-[208px] md:w-[228px] short:w-[200px]"
              />
              <span className="mt-1.5 text-[13px] font-medium tracking-wide text-ink-3">
                by <span className="font-semibold text-brand">Orion Castings</span>
              </span>
            </h1>
            {user ? (
              <>
                <h2 className="text-[28px] leading-tight font-bold text-ink">Sesión iniciada</h2>
                <p className="mt-2 mb-7 text-sm leading-normal text-ink-3 short:mb-5">
                  Entraste como <b className="font-semibold text-ink">{user.displayName}</b> (
                  {ROLE_LABELS[user.role] ?? user.role}).
                </p>
                <a href={target} className={`${btnPrimary} h-12 w-full`}>
                  Continuar
                  <ArrowRight size={17} aria-hidden />
                </a>
                <form action={logoutAction} className="mt-3">
                  <button type="submit" className={`${btnSecondary} h-11 w-full`}>
                    <LogOut size={17} aria-hidden />
                    Cerrar sesión y entrar con otro usuario
                  </button>
                </form>
              </>
            ) : (
              <>
                <h2 className="text-[28px] leading-tight font-bold text-ink">Iniciar sesión</h2>
                <p className="mt-2 mb-7 text-sm leading-normal text-ink-3 short:mb-5">
                  Accede con tus credenciales de ATLAS para gestionar y actualizar información de la
                  planta.
                </p>
                <LoginForm next={target} />
              </>
            )}
          </div>
        </div>
        <p className="pb-6 text-center text-xs text-ink-3 short:pb-4">Orion Castings · Sistema interno</p>
      </section>
    </main>
  );
}
