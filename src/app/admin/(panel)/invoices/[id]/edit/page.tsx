import Link from "next/link";
import { Suspense } from "react";
import InvoiceForm from "@/components/admin/InvoiceForm";
import Loader from "@/components/admin/Loader";
import PageHead from "@/components/admin/PageHead";
import { getCustomer, getInvoice, getInvoiceSetup } from "@/lib/billing-data";
import { invoiceInput, invoiceLabel } from "@/lib/invoice";
import { quotationLabel } from "@/lib/quotation";
import { getQuotation } from "@/lib/quotation-data";

type Props = PageProps<"/admin/invoices/[id]/edit">;

async function Edit({ params }: Pick<Props, "params">) {
  const { id } = await params;
  const [{ invoice, items, message }, { setup, message: setupMessage }] = await Promise.all([getInvoice(id), getInvoiceSetup()]);
  if (!invoice || !setup) return <section className="adm-card"><p className="adm-empty" role="alert">{message || setupMessage}</p></section>;
  if (invoice.status !== "draft")
    return (
      <section className="adm-card">
        <p className="adm-empty">An issued invoice is locked. <Link className="adm-text-link" href={`/admin/invoices/${invoice.id}`}>Open {invoiceLabel(invoice)}</Link> to see or duplicate it.</p>
      </section>
    );
  const [customer, quotation] = await Promise.all([
    invoice.customer_id ? getCustomer(String(invoice.customer_id)).then((c) => ({ id: invoice.customer_id!, name: c.customer?.name ?? `#${invoice.customer_id}` })) : null,
    invoice.quotation_id ? getQuotation(String(invoice.quotation_id)).then((q) => (q.quotation ? quotationLabel(q.quotation) : `#${invoice.quotation_id}`)) : undefined,
  ]);
  return (
    <InvoiceForm
      key={`${invoice.id} ${invoice.updated_at}`} id={invoice.id} start={invoiceInput({ ...invoice, items })}
      business={setup.business} type={setup.settings.gst_type} dueDays={setup.settings.due_days} customer={customer} quotation={quotation}
    />
  );
}

export default function EditInvoicePage({ params }: Props) {
  return (
    <>
      <PageHead title="Edit invoice" />
      <Suspense fallback={<section className="adm-card"><Loader label="Loading invoice…" /></section>}><Edit params={params} /></Suspense>
    </>
  );
}
