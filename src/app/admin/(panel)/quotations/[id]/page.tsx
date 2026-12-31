import Link from "next/link";
import { Suspense } from "react";
import LinkedInvoices from "@/components/admin/LinkedInvoices";
import LinkedPayments from "@/components/admin/LinkedPayments";
import Loader from "@/components/admin/Loader";
import PageHead from "@/components/admin/PageHead";
import QuotationActions from "@/components/admin/QuotationActions";
import QuotationViews from "@/components/admin/QuotationViews";
import QuotationPaper from "@/components/QuotationPaper";
import { formatDate, requireAdmin } from "@/lib/admin";
import {
  BUSINESS_KEYS, gstMissing, quotationLabel, quotationStatus, rupees, waNumber, whatsappHref, type Quotation, type QuotationItem,
} from "@/lib/quotation";
import { invoiceLabel, type Invoice } from "@/lib/invoice";
import { getImages, getQuotation, getSettings } from "@/lib/quotation-data";
import { site } from "@/lib/site";

type Props = PageProps<"/admin/quotations/[id]">;

async function History({ quotation: q }: { quotation: Quotation }) {
  const { supabase } = await requireAdmin();
  const { data } = await supabase
    .from("quotations")
    .select("id, number, revision, status, valid_until, grand_total, created_at, sent_at, accepted_at, rejected_at")
    .eq("number", q.number)
    .order("revision", { ascending: false })
    .returns<Quotation[]>();
  return (
    <ol className="q-history">
      {(data ?? []).map((r) => {
        const status = quotationStatus(r);
        const label = r.revision ? `Revision R${r.revision}` : "First version";
        const steps = [["Created", r.created_at], ["Sent", r.sent_at], ["Accepted", r.accepted_at], ["Rejected", r.rejected_at]] as const;
        return (
          <li key={r.id}>
            <div>
              {r.id === q.id ? <strong>{label}</strong> : <Link href={`/admin/quotations/${r.id}`}>{label}</Link>}
              <span className={`pill ${status.tone}`}><i></i>{status.label}</span>
            </div>
            <p>{rupees(r.grand_total)}</p>
            {steps.map(([name, at]) => at && <p key={name}>{name} {formatDate(at)}</p>)}
          </li>
        );
      })}
    </ol>
  );
}

// The invoice made from an accepted quotation, if there is one. Before
// supabase/010_invoices.sql has been run there is none.
async function getInvoiceOf(q: Quotation) {
  if (q.status !== "accepted") return null;
  const { supabase } = await requireAdmin();
  const { data } = await supabase.from("invoices").select("id, number, status").eq("quotation_id", q.id).neq("status", "cancelled").maybeSingle<Invoice>();
  return data && { id: data.id, label: invoiceLabel(data), draft: data.status === "draft" };
}

async function Record({ quotation: q, items }: { quotation: Quotation; items: QuotationItem[] }) {
  const [images, { settings }, invoice] = await Promise.all([getImages(q.business.logo_id, q.business.signature_id), getSettings(), getInvoiceOf(q)]);
  const label = quotationLabel(q);
  const status = quotationStatus(q);
  const link = `${site.url}/q/${q.share_token}`;
  const outdated = q.status === "draft" && settings && BUSINESS_KEYS.some((k) => (settings[k] ?? null) !== (q.business[k] ?? null));
  return (
    <>
      <QuotationActions
        id={q.id}
        label={label}
        customer={q.customer_name}
        status={status.value}
        total={rupees(q.grand_total)}
        gstMissing={gstMissing(q, items)}
        phone={waNumber(q.phone) && q.phone}
        whatsapp={whatsappHref(q, items, link)}
        whatsappAnyone={whatsappHref(q, items, link, "")}
        link={link}
        shareEnabled={q.share_enabled}
        invoice={invoice}
      />
      {outdated && <p className="note adm-toast warn">Your business details or GSTIN changed after this draft was saved. Open Edit and save it to use the new ones.</p>}
      <div className="adm-record">
        <section className="adm-card"><QuotationPaper quotation={q} items={items} images={images} /></section>
        <aside className="adm-record-side">
          <section className="adm-card pad">
            <div className="adm-card-head"><h2>History</h2><span className={`pill ${status.tone}`}><i></i>{status.label}</span></div>
            <Suspense fallback={<Loader />}><History quotation={q} /></Suspense>
            {q.enquiry_id && <Link className="adm-text-link" href={`/admin/enquiries/${q.enquiry_id}`}>Open enquiry #{q.enquiry_id}</Link>}
            {q.customer_id && <p><Link className="adm-text-link" href={`/admin/customers/${q.customer_id}`}>Open customer</Link></p>}
          </section>
          <section className="adm-card pad">
            <div className="adm-card-head"><h2>Customer views</h2></div>
            <Suspense fallback={<Loader />}><QuotationViews id={q.id} sent={Boolean(q.sent_at)} /></Suspense>
          </section>
          {q.status === "accepted" && (
            <section className="adm-card pad">
              <div className="adm-card-head"><h2>Invoice</h2></div>
              <Suspense fallback={<Loader />}><LinkedInvoices by="quotation_id" id={q.id} /></Suspense>
            </section>
          )}
          {q.status === "accepted" && (
            <section className="adm-card pad">
              <div className="adm-card-head"><h2>Advance payments</h2></div>
              <Suspense fallback={<Loader />}><LinkedPayments by="quotation_id" id={q.id} /></Suspense>
            </section>
          )}
          <section className="adm-card pad">
            <div className="adm-card-head"><h2>Internal notes</h2></div>
            <p className="q-notes">{q.internal_notes || "No notes."}</p>
            <p className="adm-field-hint">The customer never sees these.</p>
          </section>
        </aside>
      </div>
    </>
  );
}

async function Page({ params }: Pick<Props, "params">) {
  const { quotation, items, message } = await getQuotation((await params).id);
  return (
    <>
      <PageHead
        title={quotation ? quotationLabel(quotation) : "Quotation"}
        actions={<Link href="/admin/quotations" className="btn btn-plain">Back to quotations</Link>}
      />
      {quotation ? <Record key={quotation.id} quotation={quotation} items={items} /> : <section className="adm-card"><p className="adm-empty" role="alert">{message}</p></section>}
    </>
  );
}

export default function QuotationPage({ params }: Props) {
  return (
    <div className="adm-touch">
      <Suspense fallback={<><PageHead title="Quotation" /><section className="adm-card"><Loader label="Loading quotation…" /></section></>}>
        <Page params={params} />
      </Suspense>
    </div>
  );
}
