import { isShareToken } from "@/lib/quotation";
import { recordView } from "@/lib/view-record";

// Called by <ViewSignal> once the customer has the quotation in front of them.
export async function POST(request: Request, { params }: RouteContext<"/q/[token]/seen">) {
  const { token } = await params;
  if (isShareToken(token)) await recordView(request, token, "page");
  return new Response(null, { status: 204 });
}
