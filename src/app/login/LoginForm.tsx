"use client";

import { useActionState } from "react";
import { initialActionState } from "@/lib/validation/form";
import { loginAction } from "./actions";

export function LoginForm({ next }: { next?: string }) {
  const [state, action, pending] = useActionState(loginAction, initialActionState);
  return (
    <form action={action} className="space-y-4">
      {!state.ok && state.message && (
        <p role="alert" className="border-l-4 border-red bg-red/10 px-3 py-2 text-sm text-red-2">
          {state.message}
        </p>
      )}
      <input type="hidden" name="next" value={next ?? ""} />
      <label className="block">
        <span className="display text-xs font-semibold tracking-wider">Email</span>
        <input
          name="email"
          type="email"
          autoComplete="username"
          defaultValue={typeof state.values?.email === "string" ? state.values.email : ""}
          className="field-input mt-1"
          required
        />
      </label>
      <label className="block">
        <span className="display text-xs font-semibold tracking-wider">Password</span>
        <input name="password" type="password" autoComplete="current-password" className="field-input mt-1" required />
      </label>
      <button className="btn w-full justify-center" disabled={pending}>
        {pending ? "Signing in…" : "Sign in"}
      </button>
    </form>
  );
}
