import Link from "next/link";
import { Suspense } from "react";
import Loader from "@/components/admin/Loader";
import PageHead from "@/components/admin/PageHead";
import QuotationForm from "@/components/admin/QuotationForm";
import { CUSTOMER_FIELDS, itemInputs, OTHER_FIELDS, quotationLabel, type Quotation, type QuotationInput, type QuotationItem } from "@/lib/quotation";
import { getCustomer } from "@/lib/billing-data";
import { getQuotation, getSettings } from "@/lib/quotation-data";

type Props = PageProps<"/admin/quotations/[id]/edit">;

// A saved draft as text for the form's boxes. An unused charge is left empty.
function toInput(q: Quotation, items: QuotationItem[]): QuotationInput {
  const text = (v: unknown) => (v === null || v === undefined ? "" : String(v));
  const fields = Object.fromEntries([...CUSTOMER_FIELDS, ...OTHER_FIELDS].map((k) => [k, text(q[k])])) as Omit<QuotationInput, "items" | "enquiry_id" | "customer_id">;
  for (const k of ["discount_value", "transport_amount", "fitting_amount"] as const) if (!Number(fields[k])) fields[k] = "";
  return {
    ...fields,
    enquiry_id: q.enquiry_id,
    items: itemInputs(items),
  };
}

async function Edit({ params }: Pick<Props, "params">) {
  const { id } = await params;
  const [{ quotation, items, message }, { settings, message: settingsMessage }] = await Promise.all([getQuotation(id), getSettings()]);
  if (!quotation || !settings) return <section className="adm-card"><p className="adm-empty" role="alert">{message || settingsMessage}</p></section>;
  if (quotation.status !== "draft")
    return (
      <section className="adm-card">
        <p className="adm-empty">Only drafts can be edited. <Link className="adm-text-link" href={`/admin/quotations/${quotation.id}`}>Open {quotationLabel(quotation)}</Link> to revise or duplicate it.</p>
      </section>
    );
  const customer = quotation.customer_id ? (await getCustomer(String(quotation.customer_id))).customer : null;
  return <QuotationForm key={`${quotation.id} ${quotation.updated_at}`} id={quotation.id} start={toInput(quotation, items)} business={settings} customer={quotation.customer_id ? { id: quotation.customer_id, name: customer?.name ?? `#${quotation.customer_id}` } : null} />;
}

export default function EditQuotationPage({ params }: Props) {
  return (
    <>
      <PageHead title="Edit quotation" />
      <Suspense fallback={<section className="adm-card"><Loader label="Loading quotation…" /></section>}><Edit params={params} /></Suspense>
    </>
  );
}
