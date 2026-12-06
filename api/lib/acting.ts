import * as cookie from "cookie";
import { and, eq } from "drizzle-orm";
import { users } from "@db/schema";
import type { User } from "@db/schema";
import { getDb } from "../queries/connection";

/**
 * Back office: staff work on one client's file at a time. The chosen client id is kept in this cookie; it is honoured
 * only when the signed-in user is staff (role "admin") and the target is a client (role "user"). Client-scoped
 * procedures and file routes then run as that client, while staff-only actions keep the real staff user.
 */
export const ACTING_COOKIE = "rt_office_client";

export async function resolveActing(user: User, headers: Headers): Promise<{ user: User; staff?: User }> {
  if (user.role !== "admin") return { user };
  const raw = cookie.parse(headers.get("cookie") || "")[ACTING_COOKIE];
  const id = Number(raw);
  if (!raw || !Number.isInteger(id) || id <= 0) return { user };
  const client = await getDb().query.users.findFirst({ where: and(eq(users.id, id), eq(users.role, "user")) });
  return client ? { user: client, staff: user } : { user };
}

/** Set-Cookie value that selects a client (or clears the choice with null). */
export function actingCookie(headers: Headers, clientId: number | null) {
  const local = /^(localhost|127\.0\.0\.1)(:\d+)?$/.test(headers.get("host") ?? "");
  return cookie.serialize(ACTING_COOKIE, clientId ? String(clientId) : "", {
    httpOnly: true, path: "/", sameSite: "lax", secure: !local, maxAge: clientId ? 60 * 60 * 12 : 0,
  });
}
