import { getSessionUser } from "@/lib/auth/session";
import { templateFile } from "@/import/templates";

/** Download a CSV or JSON template: /admin/import/templates/results.csv, /season.json … */
export async function GET(_req: Request, { params }: { params: Promise<{ file: string }> }) {
  if (!(await getSessionUser())) return new Response("Sign in to download templates.", { status: 401 });
  const { file } = await params;
  const t = templateFile(file);
  if (!t) return new Response("No such template.", { status: 404 });
  return new Response(t.body, { headers: { "content-type": t.contentType, "content-disposition": `attachment; filename="nascar-rewritten-${file}"` } });
}
