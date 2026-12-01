"use client";
import { ArrowRight, CircleAlert, Eye, EyeOff, LoaderCircle, Lock, MapIcon, User } from "lucide-react";
import { useActionState, useState } from "react";
import { btnPrimary, btnSecondary } from "@/ui/kit";
import { loginAction } from "./actions";

/** 48px fields with a leading icon; red border while the last attempt failed. */
const field = (invalid: boolean) =>
  `h-12 w-full rounded-control border bg-panel pl-10 text-sm text-ink transition-colors duration-150 placeholder:text-ink-disabled hover:border-silver focus:border-accent focus:ring-2 focus:ring-accent/25 focus:outline-none disabled:cursor-not-allowed disabled:bg-surface-2 ${
    invalid ? "border-edge-critical" : "border-line"
  }`;
const label = "mb-1.5 block text-[13px] font-medium text-ink";

export function LoginForm({ next }: { next: string }) {
  const [error, action, pending] = useActionState(loginAction, null);
  const [shown, setShown] = useState(false);
  // the last error stays up while retrying (no jump); a success navigates away
  const invalid = !!error;
  return (
    <>
      <form action={action} aria-busy={pending} className="flex flex-col">
        <input type="hidden" name="next" value={next} />
        {/* the space is reserved by the message itself; nothing above it moves */}
        {invalid && (
          <p
            role="alert"
            className="mb-4 flex items-start gap-2 rounded-control border border-edge-critical/30 bg-hold-bg p-3 text-[13px] text-hold"
          >
            <CircleAlert size={16} aria-hidden className="mt-px shrink-0" />
            {error}
          </p>
        )}
        <label htmlFor="login-user" className={label}>
          Usuario
        </label>
        <div className="relative mb-4">
          <User
            size={17}
            aria-hidden
            className="pointer-events-none absolute top-1/2 left-3.5 -translate-y-1/2 text-ink-3"
          />
          <input
            id="login-user"
            name="username"
            required
            autoComplete="username"
            autoCapitalize="none"
            spellCheck={false}
            placeholder="Ingresa tu usuario"
            readOnly={pending}
            aria-invalid={invalid || undefined}
            className={`${field(invalid)} pr-3`}
          />
        </div>
        <label htmlFor="login-password" className={label}>
          Contraseña
        </label>
        <div className="relative">
          <Lock
            size={17}
            aria-hidden
            className="pointer-events-none absolute top-1/2 left-3.5 -translate-y-1/2 text-ink-3"
          />
          <input
            id="login-password"
            name="password"
            type={shown ? "text" : "password"}
            required
            autoComplete="current-password"
            placeholder="Ingresa tu contraseña"
            readOnly={pending}
            aria-invalid={invalid || undefined}
            className={`${field(invalid)} pr-11`}
          />
          {/* type="button": never submits; only changes how the field shows the same value */}
          <button
            type="button"
            onClick={() => setShown((s) => !s)}
            aria-label={shown ? "Ocultar contraseña" : "Mostrar contraseña"}
            aria-pressed={shown}
            aria-controls="login-password"
            title={shown ? "Ocultar contraseña" : "Mostrar contraseña"}
            className="absolute top-1/2 right-1.5 flex h-9 w-9 -translate-y-1/2 items-center justify-center rounded-control text-ink-3 transition-colors duration-150 hover:bg-hover hover:text-ink"
          >
            {shown ? <EyeOff size={17} aria-hidden /> : <Eye size={17} aria-hidden />}
          </button>
        </div>
        <button
          type="submit"
          disabled={pending}
          className={`${btnPrimary} mt-5 h-12 w-full active:bg-brand-dark`}
        >
          {pending ? (
            <>
              <LoaderCircle size={17} aria-hidden className="motion-safe:animate-spin" />
              Iniciando sesión…
            </>
          ) : (
            <>
              Iniciar sesión
              <ArrowRight size={17} aria-hidden />
            </>
          )}
        </button>
      </form>

      <div className="mt-7 border-t border-line pt-5 short:mt-5 short:pt-4">
        <p className="mb-3 text-center text-[13px] text-ink-3">¿Solo necesitas consultar la planta?</p>
        {/* a plain link (no prefetch): opening it is what records the choice */}
        <a
          href={`/entrar/consulta?next=${encodeURIComponent(next)}`}
          className={`${btnSecondary} h-11 w-full text-brand hover:bg-selected`}
        >
          <MapIcon size={17} aria-hidden />
          Consultar planta sin iniciar sesión
        </a>
      </div>
    </>
  );
}
