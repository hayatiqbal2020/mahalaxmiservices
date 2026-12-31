import Link from "next/link";
import { Suspense } from "react";
import DocumentPaper from "@/components/DocumentPaper";
import ActivityHistory from "@/components/admin/ActivityHistory";
import InvoiceActions from "@/components/admin/InvoiceActions";
import LinkedCredits from "@/components/admin/LinkedCredits";
import LinkedPayments from "@/components/admin/LinkedPayments";
import LinkedRefunds from "@/components/admin/LinkedRefunds";
import Loader from "@/components/admin/Loader";
import PageHead from "@/components/admin/PageHead";
import { getInvoice, getInvoiceSetup } from "@/lib/billing-data";
import { rupees, showDate, waNumber, type Business } from "@/lib/gst";
import {
  invoiceBalance, invoiceLabel, invoiceStatus, invoiceView, invoiceWhatsapp, missingToIssue, type GstType, type Invoice, type InvoiceItem,
} from "@/lib/invoice";
import { quotationLabel } from "@/lib/quotation";
import { getImages, getQuotation } from "@/lib/quotation-data";
import { site } from "@/lib/site";

type Props = PageProps<"/admin/invoices/[id]">;

// What a draft still needs before it can be issued.
function blockedBy(inv: Invoice, items: InvoiceItem[], business: Business, type: GstType) {
  if (type !== "unregistered" && !business.gstin) return "Add your GSTIN in Quotations → Settings before you issue this invoice.";
  if (inv.gst_type !== type || inv.business.state !== business.state || inv.business.gstin !== (type === "unregistered" ? "" : business.gstin))
    return "Your GST type, state or GSTIN changed after this draft was saved. Open Edit, check it and save it before you issue it.";
  const missing = Object.keys(missingToIssue(inv, items));
  const needs = [missing.some((k) => k.endsWith("hsn") || k.endsWith("hsn_sac")) && "HSN/SAC", missing.some((k) => k.endsWith("gst") || k.endsWith("gst_percent")) && "GST %"].filter(Boolean);
  return needs.length ? `Some items or charges have no ${needs.join(" or ")}. Open Edit and fill them in before you issue this invoice.` : "";
}

// Why an issued invoice cannot be cancelled now.
const keepReason = (inv: Invoice) =>
  inv.credited > 0 ? "This invoice cannot be cancelled because it has a credit note. Make another credit note for the rest instead."
    : inv.paid + inv.refundable + inv.held > 0 ? "This invoice cannot be cancelled because it has a payment, or a cheque that is not cleared. Reverse the payment first if it was a mistake, or make a credit note instead."
    : "";

// What is paid on an invoice. A draft shows the advances that will be used.
function Money({ invoice: inv }: { invoice: Invoice }) {
  const draft = inv.status === "draft";
  if (draft && !inv.quotation_id) return null;
  return (
    <section className="adm-card pad">
      <div className="adm-card-head"><h2>{draft ? "Advance payments" : "Payments"}</h2></div>
      {inv.status === "issued" && (
        <dl className="q-sums r-sums">
          <div><dt>Total</dt><dd>{rupees(inv.grand_total)}</dd></div>
          {inv.credited > 0 && <div><dt>Credit notes</dt><dd>- {rupees(inv.credited)}</dd></div>}
          <div><dt>Paid</dt><dd>{rupees(inv.paid)}</dd></div>
          {inv.held > 0 && <div><dt>Cheque pending</dt><dd>{rupees(inv.held)}</dd></div>}
          <div><dt><strong>Balance</strong></dt><dd><strong>{rupees(invoiceBalance(inv))}</strong></dd></div>
          {inv.refundable > 0 && <div><dt><strong>To be refunded</strong></dt><dd><strong>{rupees(inv.refundable)}</strong></dd></div>}
        </dl>
      )}
      <Suspense fallback={<Loader />}>
        {draft ? <LinkedPayments by="quotation_id" id={inv.quotation_id ?? 0} /> : <LinkedPayments by="invoice_id" id={inv.id} />}
        {!draft && <LinkedRefunds id={inv.id} />}
      </Suspense>
      {draft && <p className="adm-field-hint">An advance is used for this invoice when you issue it.</p>}
    </section>
  );
}

async function Record({ invoice: inv, items }: { invoice: Invoice; items: InvoiceItem[] }) {
  const draft = inv.status === "draft";
  const [images, { setup }, from] = await Promise.all([
    getImages(inv.business.logo_id, inv.business.signature_id),
    getInvoiceSetup(),
    inv.quotation_id ? getQuotation(String(inv.quotation_id)) : null,
  ]);
  const quotation = from?.quotation;
  const status = invoiceStatus(inv);
  const open = invoiceBalance(inv) - inv.held > 0.004; // something to pay, apart from waiting cheques
  const link = `${site.url}/i/${inv.share_token}`;
  const messages = (kind: "new" | "reminder") => ({ known: invoiceWhatsapp(kind, inv, link), anyone: invoiceWhatsapp(kind, inv, link, "") });
  return (
    <>
      <InvoiceActions
        id={inv.id}
        label={invoiceLabel(inv)}
        status={inv.status}
        copies={inv.gst_type === "regular"}
        customer={inv.customer_name}
        phone={waNumber(inv.phone) && inv.phone}
        link={link}
        shareEnabled={inv.share_enabled}
        whatsapp={messages("new")}
        payable={open}
        refund={inv.refundable > 0}
        creditable={inv.status === "issued" && inv.credited < inv.grand_total}
        keep={keepReason(inv)}
        reminder={status.value === "overdue" && open ? messages("reminder") : null}
        summary={`${rupees(inv.grand_total)} for ${inv.customer_name}, dated ${showDate(inv.invoice_date)}`}
        blocked={draft && setup ? blockedBy(inv, items, setup.business, setup.settings.gst_type) : ""}
      />
      {draft && quotation && quotation.grand_total !== inv.grand_total && (
        <p className="note adm-toast warn">This total is {rupees(inv.grand_total)}, but the customer accepted {rupees(quotation.grand_total)} in quotation {quotationLabel(quotation)}. Check it before you issue it.</p>
      )}
      <div className="adm-record">
        <section className="adm-card"><DocumentPaper view={invoiceView(inv)} items={items} images={images} /></section>
        <aside className="adm-record-side">
          <Money invoice={inv} />
          {inv.credited > 0 && (
            <section className="adm-card pad">
              <div className="adm-card-head"><h2>Credit notes</h2></div>
              <Suspense fallback={<Loader />}><LinkedCredits by="invoice_id" id={inv.id} /></Suspense>
            </section>
          )}
          <section className="adm-card pad">
            <div className="adm-card-head"><h2>History</h2><span className={`pill ${status.tone}`}><i></i>{status.label}</span></div>
            <Suspense fallback={<Loader />}><ActivityHistory document="invoice" id={inv.id} created={inv.created_at} /></Suspense>
            {inv.quotation_id && <p><Link className="adm-text-link" href={`/admin/quotations/${inv.quotation_id}`}>Open quotation {quotation && quotationLabel(quotation)}</Link></p>}
            {inv.customer_id && <p><Link className="adm-text-link" href={`/admin/customers/${inv.customer_id}`}>Open customer</Link></p>}
          </section>
          <section className="adm-card pad">
            <div className="adm-card-head"><h2>Internal notes</h2></div>
            <p className="q-notes">{inv.internal_notes || "No notes."}</p>
            <p className="adm-field-hint">The customer never sees these.</p>
          </section>
        </aside>
      </div>
    </>
  );
}

async function Page({ params }: Pick<Props, "params">) {
  const { invoice, items, message } = await getInvoice((await params).id);
  return (
    <>
      <PageHead
        title={invoice ? invoiceLabel(invoice) : "Invoice"}
        actions={<Link href="/admin/invoices" className="btn btn-plain">Back to invoices</Link>}
      />
      {invoice ? <Record key={invoice.id} invoice={invoice} items={items} /> : <section className="adm-card"><p className="adm-empty" role="alert">{message}</p></section>}
    </>
  );
}

export default function InvoicePage({ params }: Props) {
  return (
    <div className="adm-touch">
      <Suspense fallback={<><PageHead title="Invoice" /><section className="adm-card"><Loader label="Loading invoice…" /></section></>}>
        <Page params={params} />
      </Suspense>
    </div>
  );
}
