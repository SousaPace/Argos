-- Argos login (2026-11-30). The users and their roles live in Atlas (app_user, read-only from
-- here); Argos keeps only its own sessions and failed attempts. Only a hash of each session token
-- is stored: a copy of this table yields no usable cookie.
create table argos_session (
  token_hash  text primary key,
  user_id     uuid not null,           -- Atlas app_user.id
  username    text not null,
  created_at  timestamptz not null default now(),
  expires_at  timestamptz not null,
  revoked_at  timestamptz
);
create index argos_session_user on argos_session (user_id);

-- Failed logins, for the brute-force brake (5 in a row within 5 minutes lock the account 5 min).
create table argos_login_failure (
  id        bigserial primary key,
  username  text not null,
  at        timestamptz not null default now()
);
create index argos_login_failure_user on argos_login_failure (username, at desc);
