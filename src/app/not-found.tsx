import Link from "next/link";

export default function NotFound() {
  return (
    <div className="min-h-screen flex flex-col">
      <div className="bg-ink text-paper">
        <div className="mx-auto max-w-6xl px-4 py-4 display italic font-extrabold text-3xl">
          NASCAR <span className="text-red">Rewritten</span>
        </div>
        <div className="h-1 bg-gold" />
      </div>
      <main className="flex-1 mx-auto max-w-xl px-4 py-16 text-center">
        <div className="display text-red font-semibold tracking-widest">Not in the record</div>
        <h1 className="display text-5xl font-bold mt-1">Page Not Found</h1>
        <p className="mt-4 text-ink-2">The archive has no page at this address.</p>
        <Link href="/" className="btn mt-6">Return to the archive</Link>
      </main>
    </div>
  );
}
