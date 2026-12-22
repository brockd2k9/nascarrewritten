import Link from "next/link";
import { AdminNav } from "@/components/admin/AdminNav";
import { SearchableSelects } from "@/components/admin/SearchableSelects";
import { requireAdmin } from "@/lib/auth/guard";
import { formatPartialDate } from "@/lib/dates";
import { getUniverse } from "@/lib/universe";
import { logoutAction } from "../login/actions";

export const metadata = { title: { default: "Administration", template: "%s — Admin — NASCAR Rewritten" }, robots: { index: false } };
export const dynamic = "force-dynamic";

export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  const user = await requireAdmin();
  const u = await getUniverse();
  return (
    <div className="min-h-screen grid md:grid-cols-[15rem_1fr]">
      <aside className="bg-ink text-paper md:min-h-screen">
        <div className="px-3 py-4 border-b border-paper/15">
          <Link href="/admin" className="display font-extrabold text-xl leading-none block">
            NASCAR <span className="text-red">Rewritten</span>
          </Link>
          <div className="display text-[0.7rem] tracking-[0.2em] text-paper/60 mt-1">Archive Administration</div>
        </div>
        <div className="py-4">
          <AdminNav />
        </div>
      </aside>
      <div className="min-w-0">
        <header className="flex flex-wrap items-center justify-between gap-2 border-b border-rule bg-paper-2 px-6 py-2 text-sm">
          <div className="display tracking-wider text-ink-2">
            Universe date: <strong>{formatPartialDate(u.currentDate, "DAY")}</strong>
          </div>
          <div className="flex items-center gap-4">
            <Link href="/" className="link" target="_blank">View public site ↗</Link>
            <span className="text-ink-3">{user.name}</span>
            <form action={logoutAction}>
              <button className="btn btn-secondary btn-sm">Sign out</button>
            </form>
          </div>
        </header>
        <main className="px-6 py-6 max-w-6xl">{children}</main>
        <SearchableSelects />
      </div>
    </div>
  );
}
