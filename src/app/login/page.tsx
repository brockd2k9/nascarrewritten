import Link from "next/link";
import { redirect } from "next/navigation";
import { getSessionUser } from "@/lib/auth/session";
import { LoginForm } from "./LoginForm";

export const metadata = { title: "Administrator sign-in", robots: { index: false } };

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ next?: string; error?: string }> }) {
  const { next, error } = await searchParams;
  const user = await getSessionUser();
  if (user && user.role === "ADMIN") redirect("/admin");
  return (
    <div className="min-h-screen flex flex-col">
      <div className="bg-ink text-paper">
        <div className="mx-auto max-w-md px-4 py-4 display italic font-extrabold text-3xl">
          NASCAR <span className="text-red">Rewritten</span>
        </div>
        <div className="h-1 bg-gold" />
      </div>
      <main className="flex-1 mx-auto w-full max-w-md px-4 py-12">
        <h1 className="display text-2xl font-bold mb-1">Archive Administration</h1>
        <p className="text-sm text-ink-3 mb-6">Sign in to manage the archive.</p>
        {error === "forbidden" && (
          <p className="mb-4 text-sm text-red">Your account does not have administrator access.</p>
        )}
        <div className="border border-ink bg-paper p-5">
          <LoginForm next={next} />
        </div>
        <p className="mt-6 text-sm">
          <Link className="link" href="/">← Back to the archive</Link>
        </p>
      </main>
    </div>
  );
}
