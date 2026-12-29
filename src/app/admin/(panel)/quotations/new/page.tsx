import { Suspense } from "react";
import Loader from "@/components/admin/Loader";
import PageHead from "@/components/admin/PageHead";
import QuotationForm from "@/components/admin/QuotationForm";
import { requireAdmin, type Enquiry } from "@/lib/admin";
import { addDays, today, type QuotationInput } from "@/lib/quotation";
import { getSettings } from "@/lib/quotation-data";

type Props = PageProps<"/admin/quotations/new">;

// ?enquiry=12 fills in the customer and service from enquiry 12.
async function Start({ searchParams }: Pick<Props, "searchParams">) {
  const { enquiry: from } = await searchParams;
  const { settings, message } = await getSettings();
  if (!settings) return <section className="adm-card"><p className="adm-empty" role="alert">{message}</p></section>;

  let enquiry: Pick<Enquiry, "id" | "name" | "phone" | "email" | "service"> | null = null;
  if (typeof from === "string" && /^[1-9]\d{0,14}$/.test(from)) {
    const { supabase } = await requireAdmin();
    enquiry = (await supabase.from("enquiry").select("id, name, phone, email, service").eq("id", Number(from)).maybeSingle<Enquiry>()).data;
  }
  const date = today();
  const start: QuotationInput = {
    enquiry_id: enquiry?.id ?? null,
    customer_name: enquiry?.name ?? "", company: "", phone: enquiry?.phone ?? "", email: enquiry?.email ?? "",
    billing_address: "", site_address: "", customer_state: settings.state, customer_gstin: "", service: enquiry?.service ?? "",
    quote_date: date, valid_until: addDays(date, settings.validity_days),
    discount_type: "percent", discount_value: "", transport_amount: "", transport_gst: "", fitting_amount: "", fitting_gst: "",
    terms: settings.terms, internal_notes: "", items: [],
  };
  return (
    <>
      {from && !enquiry && <p className="note adm-toast err" role="alert">That enquiry could not be loaded. You can still fill in the customer below.</p>}
      <QuotationForm key={enquiry?.id ?? "new"} id={null} start={start} business={settings} />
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
