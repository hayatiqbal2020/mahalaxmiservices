import type { Metadata } from "next";
import { Suspense } from "react";
import DocumentPaper from "@/components/DocumentPaper";
import { getPublicInvoice } from "@/lib/billing-data";
import { invoiceView } from "@/lib/invoice";
import { site } from "@/lib/site";

// The same for every link, so nothing about the customer is in the preview.
const title = `Invoice | ${site.name}`;
const description = "Your invoice, ready to view and download.";
export const metadata: Metadata = {
  title,
  description,
  robots: { index: false, follow: false },
  referrer: "no-referrer",
  alternates: { canonical: null },
  openGraph: { type: "website", siteName: site.name, title, description },
};

async function Shared({ params }: Pick<PageProps<"/i/[token]">, "params">) {
  const { token } = await params;
  const { data, failed } = await getPublicInvoice(token);
  if (!data)
    return (
      <div className="qpage-card qpage-empty">
        <h1>{failed ? "Something went wrong" : "This link is not available"}</h1>
        <p>{failed ? "Please try again in a few minutes." : "It may have been switched off."} You can call us on <a href={site.telHref}>{site.phone}</a>.</p>
      </div>
    );
  return (
    <>
      {data.invoice.status === "cancelled" && <p className="qpage-note" role="status">This invoice has been cancelled. Please do not pay it.</p>}
      <div className="qpage-card"><DocumentPaper view={invoiceView(data.invoice)} items={data.items} images={data.images} /></div>
      <div className="qpage-bar">
        <a className="btn btn-primary" href={`/i/${token}/pdf?download=1`}>Download PDF</a>
        <a className="btn btn-outline" href={`/i/${token}/pdf`} target="_blank" rel="noopener noreferrer">View PDF</a>
      </div>
    </>
  );
}

// A customer's private invoice link. No login; see getPublicInvoice().
export default function SharedInvoicePage({ params }: PageProps<"/i/[token]">) {
  return (
    <main className="qpage">
      <Suspense fallback={<div className="qpage-card qpage-empty" role="status">Loading your invoice…</div>}>
        <Shared params={params} />
      </Suspense>
    </main>
  );
}
