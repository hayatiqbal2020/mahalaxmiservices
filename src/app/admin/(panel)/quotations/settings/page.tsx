import Link from "next/link";
import { Suspense } from "react";
import Loader from "@/components/admin/Loader";
import PageHead from "@/components/admin/PageHead";
import QuotationSettingsForm from "@/components/admin/QuotationSettingsForm";
import { SETTINGS_FIELDS, type SettingsInput } from "@/lib/quotation";
import { getImages, getSettings } from "@/lib/quotation-data";

async function Settings() {
  const { settings, message } = await getSettings();
  if (!settings) return <section className="adm-card"><p className="adm-empty" role="alert">{message}</p></section>;
  const images = await getImages(settings.logo_id, settings.signature_id);
  const src = (id: string | null) => (id && images[id] ? `data:${images[id].type};base64,${images[id].data}` : "");
  const start = Object.fromEntries(SETTINGS_FIELDS.map((k) => [k, String(settings[k] ?? "")])) as SettingsInput;
  return <QuotationSettingsForm start={start} logo={src(settings.logo_id)} signature={src(settings.signature_id)} />;
}

export default function QuotationSettingsPage() {
  return (
    <>
      <PageHead title="Quotation settings" actions={<Link href="/admin/quotations" className="btn btn-plain">Back to quotations</Link>} />
      <Suspense fallback={<section className="adm-card"><Loader label="Loading settings…" /></section>}><Settings /></Suspense>
    </>
  );
}
