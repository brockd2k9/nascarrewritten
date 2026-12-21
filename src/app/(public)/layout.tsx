import { Masthead } from "@/components/public/Masthead";
import { ResultsTicker } from "@/components/public/ResultsTicker";
import { SiteFooter } from "@/components/public/SiteFooter";
import { SiteNav } from "@/components/public/SiteNav";
import { getUniverse } from "@/lib/universe";

// Archive pages read live data; nothing is baked in at build time.
export const dynamic = "force-dynamic";

export default async function PublicLayout({ children }: { children: React.ReactNode }) {
  const universe = await getUniverse();
  return (
    <>
      <a href="#main" className="sr-only focus:not-sr-only focus:absolute focus:p-2 focus:bg-gold-2">
        Skip to content
      </a>
      <ResultsTicker />
      <Masthead universe={universe} />
      <SiteNav />
      <main id="main" className="mx-auto max-w-7xl px-4 py-8">
        {children}
      </main>
      <SiteFooter universe={universe} />
    </>
  );
}
