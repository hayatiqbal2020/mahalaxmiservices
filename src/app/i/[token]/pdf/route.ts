import { getPublicInvoice } from "@/lib/billing-data";
import { COPIES, invoiceView } from "@/lib/invoice";
import { documentResponse } from "@/lib/quotation-pdf";

// The PDF behind a customer's private invoice link: the recipient's copy.
export async function GET(request: Request, { params }: RouteContext<"/i/[token]/pdf">) {
  const { data, failed } = await getPublicInvoice((await params).token);
  if (!data) return new Response(failed ? "Please try again in a few minutes." : "This link is not available.", { status: failed ? 503 : 404 });
  const { invoice, items, images } = data;
  return documentResponse(
    { view: invoiceView(invoice), items, images },
    new URL(request.url).searchParams.has("download"),
    invoice.gst_type === "regular" ? COPIES.slice(0, 1) : undefined,
  );
}
