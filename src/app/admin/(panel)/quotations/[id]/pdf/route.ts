import { getImages, getQuotation } from "@/lib/quotation-data";
import { pdfResponse } from "@/lib/quotation-pdf";

// getQuotation() checks the admin login first.
export async function GET(request: Request, { params }: RouteContext<"/admin/quotations/[id]/pdf">) {
  const { quotation, items, message } = await getQuotation((await params).id);
  if (!quotation) return new Response(message, { status: 404 });
  const images = await getImages(quotation.business.logo_id, quotation.business.signature_id);
  return pdfResponse({ quotation, items, images }, new URL(request.url).searchParams.has("download"));
}
