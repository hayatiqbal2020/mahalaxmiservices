import { Suspense } from "react";
import CustomerForm from "@/components/admin/CustomerForm";
import Loader from "@/components/admin/Loader";
import PageHead from "@/components/admin/PageHead";
import { CUSTOMER_KEYS, type CustomerInput } from "@/lib/customer";
import { getSettings } from "@/lib/quotation-data";

async function Start() {
  const { settings } = await getSettings();
  const empty = Object.fromEntries(CUSTOMER_KEYS.map((k) => [k, ""])) as CustomerInput;
  return <CustomerForm start={{ ...empty, state: settings?.state ?? "" }} />;
}

export default function NewCustomerPage() {
  return (
    <>
      <PageHead title="New customer" />
      <Suspense fallback={<section className="adm-card"><Loader /></section>}><Start /></Suspense>
    </>
  );
}
