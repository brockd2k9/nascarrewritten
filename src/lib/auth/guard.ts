import "server-only";
import { redirect } from "next/navigation";
import { getSessionUser, type SessionUser } from "./session";

/**
 * Require a signed-in administrator. Called by the admin layout AND by every
 * admin server action (server actions are reachable without the layout).
 */
export async function requireAdmin(): Promise<SessionUser> {
  const user = await getSessionUser();
  if (!user) redirect("/login");
  if (user.role !== "ADMIN") redirect("/login?error=forbidden");
  return user;
}
