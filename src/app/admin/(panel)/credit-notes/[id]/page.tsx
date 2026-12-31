import Link from "next/link";
import { Suspense } from "react";
import ActivityHistory from "@/components/admin/ActivityHistory";
import CreditActions from "@/components/admin/CreditActions";
import Loader from "@/components/admin/Loader";
import PageHead from "@/components/admin/PageHead";
import DocumentPaper from "@/components/DocumentPaper";
import { getCreditNote, getInvoice } from "@/lib/billing-data";
import { creditView, creditWhatsapp, type CreditItem, type CreditNote } from "@/lib/credit";
import { rupees, waNumber } from "@/lib/gst";
import { invoiceBalance } from "@/lib/invoice";
import { getImages } from "@/lib/quotation-data";
import { site } from "@/lib/site";

type Props = PageProps<"/admin/credit-notes/[id]">;

async function Record({ note, items, saved }: { note: CreditNote; items: CreditItem[]; saved: boolean }) {
  const [images, { invoice }] = await Promise.all([getImages(note.business.logo_id, note.business.signature_id), getInvoice(String(note.invoice_id))]);
  const balance = invoice ? invoiceBalance(invoice) : 0;
  const refundable = invoice?.refundable ?? 0;
  const link = `${site.url}/c/${note.share_token}`;
  return (
    <>
      <CreditActions
        id={note.id} label={note.number} saved={saved} invoice={note.invoice_id} refund={refundable > 0}
        customer={note.customer_name} phone={waNumber(note.phone) && note.phone} link={link} shareEnabled={note.share_enabled}
        whatsapp={{ known: creditWhatsapp(note, balance, link), anyone: creditWhatsapp(note, balance, link, "") }}
      />
      {refundable > 0 && <p className="note adm-toast warn">The customer has paid {rupees(refundable)} more than the invoice now asks for. Press Record refund when you give it back.</p>}
      <div className="adm-record">
        <section className="adm-card"><DocumentPaper view={creditView(note)} items={items} images={images} /></section>
        <aside className="adm-record-side">
          <section className="adm-card pad">
            <div className="adm-card-head"><h2>History</h2></div>
            <Suspense fallback={<Loader />}><ActivityHistory document="credit_note" id={note.id} /></Suspense>
            <p><Link className="adm-text-link" href={`/admin/invoices/${note.invoice_id}`}>Open invoice {note.invoice_number}</Link></p>
            {invoice && <p className="adm-field-hint">Invoice balance now: {rupees(balance)}</p>}
            <p><Link className="adm-text-link" href={`/admin/customers/${note.customer_id}`}>Open customer</Link></p>
          </section>
        </aside>
      </div>
    </>
  );
}

async function Page({ params, searchParams }: Props) {
  const [{ note, items, message }, { saved }] = await Promise.all([getCreditNote((await params).id), searchParams]);
  return (
    <>
      <PageHead title={note?.number ?? "Credit note"} actions={<Link href="/admin/credit-notes" className="btn btn-plain">Back to credit notes</Link>} />
      {note ? <Record key={note.id} note={note} items={items} saved={saved === "1"} /> : <section className="adm-card"><p className="adm-empty" role="alert">{message}</p></section>}
    </>
  );
}

export default function CreditNotePage({ params, searchParams }: Props) {
  return (
    <div className="adm-touch">
      <Suspense fallback={<><PageHead title="Credit note" /><section className="adm-card"><Loader label="Loading credit note…" /></section></>}>
        <Page params={params} searchParams={searchParams} />
      </Suspense>
    </div>
  );
}
