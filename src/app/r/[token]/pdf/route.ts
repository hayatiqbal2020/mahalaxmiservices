import { getPublicPayment } from "@/lib/billing-data";
import { receiptView } from "@/lib/payment";
import { receiptResponse } from "@/lib/receipt-pdf";

// The PDF behind a customer's private receipt link.
export async function GET(request: Request, { params }: RouteContext<"/r/[token]/pdf">) {
  const { data, failed } = await getPublicPayment((await params).token);
  if (!data) return new Response(failed ? "Please try again in a few minutes." : "This link is not available.", { status: failed ? 503 : 404 });
  return receiptResponse({ view: receiptView(data.payment), images: data.images }, new URL(request.url).searchParams.has("download"));
}
