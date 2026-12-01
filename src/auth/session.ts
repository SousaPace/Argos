import "server-only";
import { createHash, randomBytes } from "node:crypto";
import { cookies } from "next/headers";
import { atlasDb } from "@/atlas/db";
import { historyDb } from "@/history/db";
import { SESSION_COOKIE } from "./cookies";
import { DUMMY_HASH, verifyPassword } from "./password";
import { ACTION_LABELS, allowedLabel, can, type Action } from "./permissions";

/**
 * Argos login with Atlas's users. Atlas is only READ (app_user: password, role, active); the
 * session lives in Argos's own database. The role and "active" are re-read from Atlas on every
 * request, so a user deactivated or moved to another role in Atlas loses access at once.
 */
export { SESSION_COOKIE } from "./cookies";
const SESSION_MS = 12 * 3_600_000;
const MAX_FAILURES = 5;
const LOCK_MS = 5 * 60_000;

export type ArgosUser = { userId: string; username: string; displayName: string; role: string };

const hashToken = (token: string) => createHash("sha256").update(token).digest("hex");

type AtlasUser = {
  id: string;
  username: string;
  display_name: string;
  role: string;
  active: boolean;
  password_hash: string;
};

export type LoginResult =
  | { ok: true; token: string; expiresAt: Date; user: ArgosUser }
  | { ok: false; reason: "INVALID" | "LOCKED" };

export async function login(usernameRaw: string, password: string, now = new Date()): Promise<LoginResult> {
  const username = usernameRaw.trim().toLowerCase().slice(0, 60);
  const db = historyDb();
  const recent = (
    await db.query<{ at: Date }>(
      "select at from argos_login_failure where username = $1 and at > $2 order by at desc limit $3",
      [username, new Date(now.getTime() - LOCK_MS), MAX_FAILURES],
    )
  ).rows;
  if (recent.length >= MAX_FAILURES) return { ok: false, reason: "LOCKED" };

  const user = (
    await atlasDb().query<AtlasUser>(
      "select id, username, display_name, role::text as role, active, password_hash from app_user where username = $1",
      [username],
    )
  ).rows[0];
  const valid = await verifyPassword(password, user?.password_hash ?? DUMMY_HASH);
  if (!user || !user.active || !valid) {
    await db.query("insert into argos_login_failure (username, at) values ($1, $2)", [username, now]);
    return { ok: false, reason: "INVALID" };
  }
  await db.query("delete from argos_login_failure where username = $1", [username]);
  const token = randomBytes(32).toString("base64url");
  const expiresAt = new Date(now.getTime() + SESSION_MS);
  await db.query(
    "insert into argos_session (token_hash, user_id, username, created_at, expires_at) values ($1, $2, $3, $4, $5)",
    [hashToken(token), user.id, user.username, now, expiresAt],
  );
  return {
    ok: true,
    token,
    expiresAt,
    user: { userId: user.id, username: user.username, displayName: user.display_name, role: user.role },
  };
}

async function validate(token: string | undefined, now = new Date()): Promise<ArgosUser | null> {
  if (!token || token.length > 200) return null;
  const session = (
    await historyDb().query<{ user_id: string }>(
      "select user_id from argos_session where token_hash = $1 and revoked_at is null and expires_at > $2",
      [hashToken(token), now],
    )
  ).rows[0];
  if (!session) return null;
  const user = (
    await atlasDb().query<AtlasUser>(
      "select id, username, display_name, role::text as role, active from app_user where id = $1",
      [session.user_id],
    )
  ).rows[0];
  if (!user?.active) return null;
  return { userId: user.id, username: user.username, displayName: user.display_name, role: user.role };
}

export async function logout(token: string | undefined) {
  if (!token) return;
  await historyDb().query(
    "update argos_session set revoked_at = now() where token_hash = $1 and revoked_at is null",
    [hashToken(token)],
  );
}

/** The signed-in user of this request (pages, server actions, route handlers), or null. */
export async function currentUser(): Promise<ArgosUser | null> {
  return validate((await cookies()).get(SESSION_COOKIE)?.value);
}

/**
 * For route handlers that change data: null when allowed, else the 401/403 response to return.
 * Sends both `error` and `errors` because the screens read one or the other.
 */
export async function denied(action: Action): Promise<Response | null> {
  const user = await currentUser();
  if (can(user?.role, action)) return null;
  const error = user
    ? `Tu usuario (${user.displayName}) no puede ${ACTION_LABELS[action]}. Solo: ${allowedLabel(action)}.`
    : `Para ${ACTION_LABELS[action]} entra con tu usuario de Atlas (${allowedLabel(action)}).`;
  return Response.json({ error, errors: [error] }, { status: user ? 403 : 401 });
}
