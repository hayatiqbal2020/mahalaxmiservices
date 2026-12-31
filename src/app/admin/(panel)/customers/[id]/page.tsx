import Link from "next/link";
import { Suspense } from "react";
import ActionBar from "@/components/admin/ActionBar";
import LinkedCredits from "@/components/admin/LinkedCredits";
import LinkedInvoices from "@/components/admin/LinkedInvoices";
import LinkedQuotations from "@/components/admin/LinkedQuotations";
import LinkedPayments from "@/components/admin/LinkedPayments";
import Loader from "@/components/admin/Loader";
import PageHead from "@/components/admin/PageHead";
import { getCustomer } from "@/lib/billing-data";
import type { Customer } from "@/lib/customer";

type Props = PageProps<"/admin/customers/[id]">;

function Details({ customer: c }: { customer: Customer }) {
  const rows = [
    ["Phone", c.phone && <a href={`tel:${c.phone}`}>{c.phone}</a>],
    ["Email", c.email && <a href={`mailto:${c.email}`}>{c.email}</a>],
    ["Company", c.company], ["GSTIN", c.gstin], ["State", c.state],
  ] as const;
  return (
    <section className="adm-card adm-form">
      <div className="adm-form-body">
        <dl className="adm-details">
          {rows.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value || "—"}</dd></div>)}
          <div className="wide"><dt>Billing address</dt><dd>{c.billing_address || "—"}</dd></div>
          {c.site_address && <div className="wide"><dt>Site address</dt><dd>{c.site_address}</dd></div>}
        </dl>
      </div>
    </section>
  );
}

async function Page({ params }: Pick<Props, "params">) {
  const { customer, message } = await getCustomer((await params).id);
  return (
    <>
      <PageHead
        title={customer?.name ?? "Customer"}
        actions={<Link href="/admin/customers" className="btn btn-plain">Back to customers</Link>}
      />
      {customer && (
        <section className="adm-card q-actions" aria-label="Actions">
          <ActionBar
            actions={[
              { label: "New invoice", icon: "receipt", tone: "primary", href: `/admin/invoices/new?customer=${customer.id}` },
              { label: "New quotation", icon: "quote", href: `/admin/quotations/new?customer=${customer.id}` },
              { label: "Edit", icon: "edit", href: `/admin/customers/${customer.id}/edit` },
            ]}
          />
        </section>
      )}
      {customer ? (
        <div className="adm-record">
          <Details customer={customer} />
          <aside className="adm-record-side">
            <section className="adm-card pad">
              <div className="adm-card-head"><h2>Invoices</h2></div>
              <Suspense fallback={<Loader />}><LinkedInvoices by="customer_id" id={customer.id} /></Suspense>
            </section>
            <section className="adm-card pad">
              <div className="adm-card-head"><h2>Payments</h2></div>
              <Suspense fallback={<Loader />}><LinkedPayments by="customer_id" id={customer.id} /></Suspense>
            </section>
            <section className="adm-card pad">
              <div className="adm-card-head"><h2>Credit notes</h2></div>
              <Suspense fallback={<Loader />}><LinkedCredits by="customer_id" id={customer.id} /></Suspense>
            </section>
            <section className="adm-card pad">
              <div className="adm-card-head"><h2>Quotations</h2></div>
              <Suspense fallback={<Loader />}><LinkedQuotations by="customer_id" id={customer.id} /></Suspense>
            </section>
          </aside>
        </div>
      ) : <section className="adm-card"><p className="adm-empty" role="alert">{message}</p></section>}
    </>
  );
}

export default function CustomerPage({ params }: Props) {
  return (
    <div className="adm-touch">
      <Suspense fallback={<><PageHead title="Customer" /><section className="adm-card"><Loader label="Loading customer…" /></section></>}>
        <Page params={params} />
      </Suspense>
    </div>
  );
}
