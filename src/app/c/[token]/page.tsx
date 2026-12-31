import type { Metadata } from "next";
import { Suspense } from "react";
import DocumentPaper from "@/components/DocumentPaper";
import { getPublicCreditNote } from "@/lib/billing-data";
import { creditView } from "@/lib/credit";
import { site } from "@/lib/site";

// The same for every link, so nothing about the customer is in the preview.
const title = `Credit note | ${site.name}`;
const description = "Your credit note, ready to view and download.";
export const metadata: Metadata = {
  title,
  description,
  robots: { index: false, follow: false },
  referrer: "no-referrer",
  alternates: { canonical: null },
  openGraph: { type: "website", siteName: site.name, title, description },
};

async function Shared({ params }: Pick<PageProps<"/c/[token]">, "params">) {
  const { token } = await params;
  const { data, failed } = await getPublicCreditNote(token);
  if (!data)
    return (
      <div className="qpage-card qpage-empty">
        <h1>{failed ? "Something went wrong" : "This link is not available"}</h1>
        <p>{failed ? "Please try again in a few minutes." : "It may have been switched off."} You can call us on <a href={site.telHref}>{site.phone}</a>.</p>
      </div>
    );
  return (
    <>
      <div className="qpage-card"><DocumentPaper view={creditView(data.note)} items={data.items} images={data.images} /></div>
      <div className="qpage-bar">
        <a className="btn btn-primary" href={`/c/${token}/pdf?download=1`}>Download PDF</a>
        <a className="btn btn-outline" href={`/c/${token}/pdf`} target="_blank" rel="noopener noreferrer">View PDF</a>
      </div>
    </>
  );
}

// A customer's private credit note link. No login; see getPublicCreditNote().
export default function SharedCreditNotePage({ params }: PageProps<"/c/[token]">) {
  return (
    <main className="qpage">
      <Suspense fallback={<div className="qpage-card qpage-empty" role="status">Loading your credit note…</div>}>
        <Shared params={params} />
      </Suspense>
    </main>
  );
}
