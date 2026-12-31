import { getPayment } from "@/lib/billing-data";
import { receiptView } from "@/lib/payment";
import { getImages } from "@/lib/quotation-data";
import { receiptResponse } from "@/lib/receipt-pdf";

// getPayment() checks the admin login first.
export async function GET(request: Request, { params }: RouteContext<"/admin/payments/[id]/pdf">) {
  const { payment, message } = await getPayment((await params).id);
  if (!payment) return new Response(message, { status: 404 });
  const images = await getImages(payment.business.logo_id, payment.business.signature_id);
  return receiptResponse({ view: receiptView(payment), images }, new URL(request.url).searchParams.has("download"));
}
