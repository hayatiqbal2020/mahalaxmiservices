import { getCreditNote } from "@/lib/billing-data";
import { creditView } from "@/lib/credit";
import { getImages } from "@/lib/quotation-data";
import { documentResponse } from "@/lib/quotation-pdf";

// getCreditNote() checks the admin login first.
export async function GET(request: Request, { params }: RouteContext<"/admin/credit-notes/[id]/pdf">) {
  const { note, items, message } = await getCreditNote((await params).id);
  if (!note) return new Response(message, { status: 404 });
  const images = await getImages(note.business.logo_id, note.business.signature_id);
  return documentResponse({ view: creditView(note), items, images }, new URL(request.url).searchParams.has("download"));
}
