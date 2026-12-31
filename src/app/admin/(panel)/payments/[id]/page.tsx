import Link from "next/link";
import { Suspense } from "react";
import ActivityHistory from "@/components/admin/ActivityHistory";
import Loader from "@/components/admin/Loader";
import PageHead from "@/components/admin/PageHead";
import PaymentActions from "@/components/admin/PaymentActions";
import ReceiptPaper from "@/components/ReceiptPaper";
import { getInvoice, getPayment } from "@/lib/billing-data";
import { rupees, showDate, waNumber } from "@/lib/gst";
import { invoiceBalance } from "@/lib/invoice";
import { paymentState, paymentWhatsapp, receiptView, type Payment } from "@/lib/payment";
import { getImages } from "@/lib/quotation-data";
import { site } from "@/lib/site";

type Props = PageProps<"/admin/payments/[id]">;

async function Record({ payment: p, saved }: { payment: Payment; saved: boolean }) {
  const [images, { invoice }] = await Promise.all([
    getImages(p.business.logo_id, p.business.signature_id),
    p.invoice_id ? getInvoice(String(p.invoice_id)) : { invoice: null },
  ]);
  const state = paymentState(p.state);
  const balance = invoice && invoiceBalance(invoice);
  const link = `${site.url}/r/${p.share_token}`;
  return (
    <>
      <PaymentActions
        id={p.id} label={p.number} state={p.state} amount={rupees(p.amount)} date={p.payment_date} reference={p.reference} saved={saved}
        customer={p.customer_name} phone={waNumber(p.phone) && p.phone} link={link} shareEnabled={p.share_enabled}
        whatsapp={{ known: paymentWhatsapp(p, balance, link), anyone: paymentWhatsapp(p, balance, link, "") }}
      />
      {invoice && invoice.refundable > 0 && <p className="note adm-toast warn">{rupees(invoice.refundable)} paid on invoice {invoice.number} is more than it asks for. Open the invoice to record the refund.</p>}
      <div className="adm-record">
        <section className="adm-card"><ReceiptPaper view={receiptView(p)} images={images} /></section>
        <aside className="adm-record-side">
          <section className="adm-card pad">
            <div className="adm-card-head"><h2>History</h2><span className={`pill ${state.tone}`}><i></i>{state.label}</span></div>
            <Suspense fallback={<Loader />}><ActivityHistory document="payment" id={p.id} /></Suspense>
            {p.cleared_on && <p className="adm-field-hint">Cheque cleared on {showDate(p.cleared_on)}</p>}
            {invoice && <p><Link className="adm-text-link" href={`/admin/invoices/${invoice.id}`}>Open invoice {invoice.number}</Link></p>}
            {invoice && <p className="adm-field-hint">Balance now: {rupees(invoiceBalance(invoice))}</p>}
            {p.quotation_id && <p><Link className="adm-text-link" href={`/admin/quotations/${p.quotation_id}`}>Open quotation {p.quotation_number}</Link></p>}
            <p><Link className="adm-text-link" href={`/admin/customers/${p.customer_id}`}>Open customer</Link></p>
          </section>
          <section className="adm-card pad">
            <div className="adm-card-head"><h2>Internal note</h2></div>
            <p className="q-notes">{p.note || "No note."}</p>
            <p className="adm-field-hint">The customer never sees this.</p>
          </section>
        </aside>
      </div>
    </>
  );
}

async function Page({ params, searchParams }: Props) {
  const [{ payment, message }, { saved }] = await Promise.all([getPayment((await params).id), searchParams]);
  return (
    <>
      <PageHead title={payment?.number ?? "Payment"} actions={<Link href="/admin/payments" className="btn btn-plain">Back to payments</Link>} />
      {payment ? <Record key={payment.id} payment={payment} saved={saved === "1"} /> : <section className="adm-card"><p className="adm-empty" role="alert">{message}</p></section>}
    </>
  );
}

export default function PaymentPage({ params, searchParams }: Props) {
  return (
    <div className="adm-touch">
      <Suspense fallback={<><PageHead title="Payment" /><section className="adm-card"><Loader label="Loading payment…" /></section></>}>
        <Page params={params} searchParams={searchParams} />
      </Suspense>
    </div>
  );
}
