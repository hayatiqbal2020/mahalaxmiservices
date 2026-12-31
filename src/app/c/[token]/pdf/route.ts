import { getPublicCreditNote } from "@/lib/billing-data";
import { creditView } from "@/lib/credit";
import { documentResponse } from "@/lib/quotation-pdf";

// The PDF behind a customer's private credit note link.
export async function GET(request: Request, { params }: RouteContext<"/c/[token]/pdf">) {
  const { data, failed } = await getPublicCreditNote((await params).token);
  if (!data) return new Response(failed ? "Please try again in a few minutes." : "This link is not available.", { status: failed ? 503 : 404 });
  return documentResponse({ view: creditView(data.note), items: data.items, images: data.images }, new URL(request.url).searchParams.has("download"));
}
