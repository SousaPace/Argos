import "server-only";
import { redirect } from "next/navigation";
import { can, type Action } from "./permissions";
import { currentUser, type ArgosUser } from "./session";

/** For capture-only screens: no user → the login (and back); a user whose role can't → the map. */
export async function requirePage(action: Action, path: string): Promise<ArgosUser> {
  const user = await currentUser();
  if (!user) redirect(`/entrar?next=${encodeURIComponent(path)}`);
  if (!can(user.role, action)) redirect("/");
  return user;
}
