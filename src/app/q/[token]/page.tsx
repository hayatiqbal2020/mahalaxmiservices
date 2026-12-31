import type { Metadata } from "next";
import { Suspense } from "react";
import QuotationPaper from "@/components/QuotationPaper";
import ViewSignal from "@/components/ViewSignal";
import { getPublicQuotation } from "@/lib/quotation-data";
import { quotationStatus } from "@/lib/quotation";
import { site } from "@/lib/site";

// The same for every link, so nothing about the customer is in the preview.
const title = `Quotation | ${site.name}`;
const description = "Your quotation, ready to view and download.";
export const metadata: Metadata = {
  title,
  description,
  robots: { index: false, follow: false },
  referrer: "no-referrer",
  alternates: { canonical: null },
  openGraph: { type: "website", siteName: site.name, title, description },
};

const NOTES: Record<string, string> = {
  expired: "This quotation has passed its valid-until date. Please contact us for a current one.",
  superseded: "This quotation has been replaced by a newer version. Please contact us if you have not received it.",
};

async function Shared({ params }: Pick<PageProps<"/q/[token]">, "params">) {
  const { token } = await params;
  const { data, failed } = await getPublicQuotation(token);
  if (!data)
    return (
      <div className="qpage-card qpage-empty">
        <h1>{failed ? "Something went wrong" : "This link is not available"}</h1>
        <p>{failed ? "Please try again in a few minutes." : "It may have been switched off or replaced."} You can call us on <a href={site.telHref}>{site.phone}</a>.</p>
      </div>
    );
  const note = NOTES[quotationStatus(data.quotation).value];
  return (
    <>
      {note && <p className="qpage-note" role="status">{note}</p>}
      <div className="qpage-card"><QuotationPaper {...data} /></div>
      <p className="qpage-privacy">
        When this quotation is opened we record the time, device, approximate city and IP address, so we know it reached you. IP addresses are deleted after 90 days.
      </p>
      <ViewSignal token={token} />
      <div className="qpage-bar">
        <a className="btn btn-primary" href={`/q/${token}/pdf?download=1`}>Download PDF</a>
        <a className="btn btn-outline" href={`/q/${token}/pdf`} target="_blank" rel="noopener noreferrer">View PDF</a>
      </div>
    </>
  );
}

// A customer's private quotation link. No login; see getPublicQuotation().
export default function SharedQuotationPage({ params }: PageProps<"/q/[token]">) {
  return (
    <main className="qpage">
      <Suspense fallback={<div className="qpage-card qpage-empty" role="status">Loading your quotation…</div>}>
        <Shared params={params} />
      </Suspense>
    </main>
  );
}
