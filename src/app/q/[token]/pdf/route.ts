import { getPublicQuotation } from "@/lib/quotation-data";
import { pdfResponse } from "@/lib/quotation-pdf";
import { recordView } from "@/lib/view-record";

// The PDF behind a customer's private link.
export async function GET(request: Request, { params }: RouteContext<"/q/[token]/pdf">) {
  const { token } = await params;
  const { data, failed } = await getPublicQuotation(token);
  if (!data) return new Response(failed ? "Please try again in a few minutes." : "This link is not available.", { status: failed ? 503 : 404 });
  const download = new URL(request.url).searchParams.has("download");
  await recordView(request, token, download ? "pdf_download" : "pdf_view");
  return pdfResponse(data, download);
}
