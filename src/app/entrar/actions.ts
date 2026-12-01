"use server";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { login, logout, SESSION_COOKIE } from "@/auth/session";

/** Only paths of this site: never send the user to another host after logging in. */
function safeNext(raw: FormDataEntryValue | null): string {
  const next = typeof raw === "string" ? raw : "";
  return next.startsWith("/") && !next.startsWith("//") ? next : "/";
}

export async function loginAction(_prev: string | null, form: FormData): Promise<string | null> {
  const result = await login(String(form.get("username") ?? ""), String(form.get("password") ?? ""));
  if (!result.ok)
    return result.reason === "LOCKED"
      ? "Demasiados intentos fallidos. Espera 5 minutos."
      : "Usuario o contraseña incorrectos.";
  (await cookies()).set(SESSION_COOKIE, result.token, {
    httpOnly: true,
    sameSite: "lax",
    path: "/",
    expires: result.expiresAt,
  });
  redirect(safeNext(form.get("next")));
}

export async function logoutAction() {
  const store = await cookies();
  await logout(store.get(SESSION_COOKIE)?.value);
  store.delete(SESSION_COOKIE);
  // back to the login, where Argos always starts
  redirect("/entrar");
}
