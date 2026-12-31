import type { Metadata } from "next";
import { Suspense } from "react";
import ReceiptPaper from "@/components/ReceiptPaper";
import { getPublicPayment } from "@/lib/billing-data";
import { receiptView } from "@/lib/payment";
import { site } from "@/lib/site";

// The same for every link, so nothing about the customer is in the preview.
const title = `Payment receipt | ${site.name}`;
const description = "Your payment receipt, ready to view and download.";
export const metadata: Metadata = {
  title,
  description,
  robots: { index: false, follow: false },
  referrer: "no-referrer",
  alternates: { canonical: null },
  openGraph: { type: "website", siteName: site.name, title, description },
};

async function Shared({ params }: Pick<PageProps<"/r/[token]">, "params">) {
  const { token } = await params;
  const { data, failed } = await getPublicPayment(token);
  if (!data)
    return (
      <div className="qpage-card qpage-empty">
        <h1>{failed ? "Something went wrong" : "This link is not available"}</h1>
        <p>{failed ? "Please try again in a few minutes." : "It may have been switched off."} You can call us on <a href={site.telHref}>{site.phone}</a>.</p>
      </div>
    );
  return (
    <>
      <div className="qpage-card"><ReceiptPaper view={receiptView(data.payment)} images={data.images} /></div>
      <div className="qpage-bar">
        <a className="btn btn-primary" href={`/r/${token}/pdf?download=1`}>Download PDF</a>
        <a className="btn btn-outline" href={`/r/${token}/pdf`} target="_blank" rel="noopener noreferrer">View PDF</a>
      </div>
    </>
  );
}

// A customer's private receipt link. No login; see getPublicPayment().
export default function SharedReceiptPage({ params }: PageProps<"/r/[token]">) {
  return (
    <main className="qpage">
      <Suspense fallback={<div className="qpage-card qpage-empty" role="status">Loading your receipt…</div>}>
        <Shared params={params} />
      </Suspense>
    </main>
  );
}
