import { query } from "../db/pool.js";

export type Role = "fan" | "admin";

export interface UserRow {
  id: string;
  email: string;
  password_hash: string;
  name: string;
  role: Role;
  created_at: Date;
}

export interface PublicUser {
  id: string;
  email: string;
  name: string;
  role: Role;
  createdAt: string;
}

/** What we send to clients. The password hash never leaves the server. */
export function toPublicUser(row: UserRow): PublicUser {
  return {
    id: row.id,
    email: row.email,
    name: row.name,
    role: row.role,
    createdAt: row.created_at.toISOString(),
  };
}

export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

export async function findUserByEmail(email: string): Promise<UserRow | undefined> {
  const rows = await query<UserRow>("SELECT * FROM users WHERE lower(email) = $1", [
    normalizeEmail(email),
  ]);
  return rows[0];
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function findUserById(id: string): Promise<UserRow | undefined> {
  if (!UUID.test(id)) return undefined;
  const rows = await query<UserRow>("SELECT * FROM users WHERE id = $1", [id]);
  return rows[0];
}

/** Creates a user. Returns undefined when the email is already taken. */
export async function createUser(input: {
  email: string;
  passwordHash: string;
  name: string;
  role?: Role;
}): Promise<UserRow | undefined> {
  const rows = await query<UserRow>(
    `INSERT INTO users (email, password_hash, name, role)
     VALUES ($1, $2, $3, $4)
     ON CONFLICT (lower(email)) DO NOTHING
     RETURNING *`,
    [normalizeEmail(input.email), input.passwordHash, input.name, input.role ?? "fan"],
  );
  return rows[0];
}

export async function setRole(email: string, role: Role): Promise<UserRow | undefined> {
  const rows = await query<UserRow>(
    "UPDATE users SET role = $2 WHERE lower(email) = $1 RETURNING *",
    [normalizeEmail(email), role],
  );
  return rows[0];
}
