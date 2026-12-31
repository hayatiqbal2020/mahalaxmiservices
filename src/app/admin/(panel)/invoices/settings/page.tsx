import Link from "next/link";
import { Suspense } from "react";
import BillingSettingsForm from "@/components/admin/BillingSettingsForm";
import Loader from "@/components/admin/Loader";
import PageHead from "@/components/admin/PageHead";
import { getBillingSettings } from "@/lib/billing-data";
import { getSettings } from "@/lib/quotation-data";

async function Settings() {
  const [{ settings: business, message: businessMessage }, billing] = await Promise.all([getSettings(), getBillingSettings()]);
  if (!business || !billing.settings)
    return <section className="adm-card"><p className="adm-empty" role="alert">{businessMessage || billing.message}</p></section>;
  const { settings: s, fy, next, started } = billing;
  return (
    <BillingSettingsForm
      start={{ gst_type: s.gst_type, due_days: String(s.due_days), terms: s.terms, transport_hsn: s.transport_hsn, fitting_hsn: s.fitting_hsn, first_number: String(next) }}
      fy={fy}
      started={started}
      business={{ gstin: business.gstin, state: business.state }}
    />
  );
}

export default function BillingSettingsPage() {
  return (
    <>
      <PageHead title="Billing settings" actions={<Link href="/admin/invoices" className="btn btn-plain">Back to invoices</Link>} />
      <Suspense fallback={<section className="adm-card"><Loader label="Loading settings…" /></section>}><Settings /></Suspense>
    </>
  );
}
