"use server";

import { redirect } from "next/navigation";
import { verifyPassword } from "@/lib/auth/password";
import { createSession, destroySession } from "@/lib/auth/session";
import { db } from "@/lib/db";
import type { ActionState } from "@/lib/validation/form";

// Simple in-process throttle against password guessing (per email).
const failures = new Map<string, { count: number; until: number }>();

export async function loginAction(_prev: ActionState, fd: FormData): Promise<ActionState> {
  const email = String(fd.get("email") ?? "").trim().toLowerCase();
  const password = String(fd.get("password") ?? "");
  const fail = (message = "Incorrect email or password.") => ({
    ok: false,
    message,
    values: { email },
    submission: Date.now(),
  });
  if (!email || !password) return fail("Enter your email and password.");

  const f = failures.get(email);
  if (f && f.until > Date.now()) return fail("Too many attempts. Try again in a minute.");

  const user = await db.adminUser.findUnique({ where: { email } });
  const ok = user?.isActive ? await verifyPassword(password, user.passwordHash) : false;
  if (!user || !ok) {
    const count = (f?.count ?? 0) + 1;
    failures.set(email, { count, until: count >= 5 ? Date.now() + 60_000 : 0 });
    await new Promise((r) => setTimeout(r, 400));
    return fail();
  }
  failures.delete(email);
  await db.adminUser.update({ where: { id: user.id }, data: { lastLoginAt: new Date() } });
  await createSession(user.id);
  const next = String(fd.get("next") ?? "");
  redirect(next.startsWith("/admin") ? next : "/admin");
}

export async function logoutAction() {
  await destroySession();
  redirect("/login");
}
