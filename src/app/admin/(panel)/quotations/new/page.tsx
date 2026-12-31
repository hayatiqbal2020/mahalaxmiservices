import { Suspense } from "react";
import Loader from "@/components/admin/Loader";
import PageHead from "@/components/admin/PageHead";
import QuotationForm from "@/components/admin/QuotationForm";
import { requireAdmin, type Enquiry } from "@/lib/admin";
import { addDays, today, type QuotationInput } from "@/lib/quotation";
import { getCustomer } from "@/lib/billing-data";
import { getSettings } from "@/lib/quotation-data";

type Props = PageProps<"/admin/quotations/new">;

// ?enquiry=12 fills in the customer and service from enquiry 12, and
// ?customer=5 the details of customer 5.
async function Start({ searchParams }: Pick<Props, "searchParams">) {
  const { enquiry: from, customer: chosen } = await searchParams;
  const { settings, message } = await getSettings();
  if (!settings) return <section className="adm-card"><p className="adm-empty" role="alert">{message}</p></section>;

  let enquiry: Pick<Enquiry, "id" | "name" | "phone" | "email" | "service"> | null = null;
  if (typeof from === "string" && /^[1-9]\d{0,14}$/.test(from)) {
    const { supabase } = await requireAdmin();
    enquiry = (await supabase.from("enquiry").select("id, name, phone, email, service").eq("id", Number(from)).maybeSingle<Enquiry>()).data;
  }
  const { customer, message: customerMessage } = chosen ? await getCustomer(chosen) : { customer: null, message: "" };
  const date = today();
  const start: QuotationInput = {
    enquiry_id: enquiry?.id ?? null,
    customer_name: customer?.name ?? enquiry?.name ?? "", company: customer?.company ?? "", phone: customer?.phone || enquiry?.phone || "",
    email: customer?.email || enquiry?.email || "", billing_address: customer?.billing_address ?? "", site_address: customer?.site_address ?? "",
    customer_state: customer?.state ?? settings.state, customer_gstin: customer?.gstin ?? "", service: enquiry?.service ?? "",
    quote_date: date, valid_until: addDays(date, settings.validity_days),
    discount_type: "percent", discount_value: "", transport_amount: "", transport_gst: "", fitting_amount: "", fitting_gst: "",
    terms: settings.terms, internal_notes: "", items: [],
  };
  return (
    <>
      {from && !enquiry && <p className="note adm-toast err" role="alert">That enquiry could not be loaded. You can still fill in the customer below.</p>}
      {customerMessage && <p className="note adm-toast err" role="alert">{customerMessage}</p>}
      <QuotationForm key={`${enquiry?.id} ${customer?.id}`} id={null} start={start} business={settings} customer={customer} />
    </>
  );
}

export default function NewQuotationPage({ searchParams }: Props) {
  return (
    <>
      <PageHead title="New quotation" />
      <Suspense fallback={<section className="adm-card"><Loader /></section>}><Start searchParams={searchParams} /></Suspense>
    </>
  );
}
