import { getInvoice } from "@/lib/billing-data";
import { COPIES, invoiceView } from "@/lib/invoice";
import { getImages } from "@/lib/quotation-data";
import { documentResponse } from "@/lib/quotation-pdf";

// getInvoice() checks the admin login first. ?copies=all gives the original,
// duplicate and triplicate of a tax invoice in one file.
export async function GET(request: Request, { params }: RouteContext<"/admin/invoices/[id]/pdf">) {
  const { invoice, items, message } = await getInvoice((await params).id);
  if (!invoice) return new Response(message, { status: 404 });
  const images = await getImages(invoice.business.logo_id, invoice.business.signature_id);
  const query = new URL(request.url).searchParams;
  const copies = invoice.gst_type === "regular" ? COPIES.slice(0, query.get("copies") === "all" ? 3 : 1) : undefined;
  return documentResponse({ view: invoiceView(invoice), items, images }, query.has("download"), copies);
}
