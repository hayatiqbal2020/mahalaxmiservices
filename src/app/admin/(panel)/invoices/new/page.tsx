import { Suspense } from "react";
import InvoiceForm from "@/components/admin/InvoiceForm";
import Loader from "@/components/admin/Loader";
import PageHead from "@/components/admin/PageHead";
import { getCustomer, getInvoiceSetup } from "@/lib/billing-data";
import { newInvoice } from "@/lib/invoice";

type Props = PageProps<"/admin/invoices/new">;

// ?customer=5 fills in the details of customer 5.
async function Start({ searchParams }: Pick<Props, "searchParams">) {
  const { customer: chosen } = await searchParams;
  const [{ setup, message }, { customer, message: customerMessage }] = await Promise.all([
    getInvoiceSetup(),
    chosen ? getCustomer(chosen) : { customer: null, message: "" },
  ]);
  if (!setup) return <section className="adm-card"><p className="adm-empty" role="alert">{message}</p></section>;
  const { business, settings } = setup;
  const start = newInvoice(settings, {
    ...(customer && {
      customer_name: customer.name, company: customer.company, phone: customer.phone, email: customer.email,
      billing_address: customer.billing_address, site_address: customer.site_address, customer_gstin: customer.gstin,
    }),
    place_of_supply: customer?.state ?? business.state,
    items: [],
  });
  return (
    <>
      {customerMessage && <p className="note adm-toast err" role="alert">{customerMessage}</p>}
      <InvoiceForm key={customer?.id} id={null} start={start} business={business} type={settings.gst_type} dueDays={settings.due_days} customer={customer} />
    </>
  );
}

export default function NewInvoicePage({ searchParams }: Props) {
  return (
    <>
      <PageHead title="New invoice" />
      <Suspense fallback={<section className="adm-card"><Loader /></section>}><Start searchParams={searchParams} /></Suspense>
    </>
  );
}
