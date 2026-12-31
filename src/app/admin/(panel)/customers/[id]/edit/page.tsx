import { Suspense } from "react";
import CustomerForm from "@/components/admin/CustomerForm";
import Loader from "@/components/admin/Loader";
import PageHead from "@/components/admin/PageHead";
import { getCustomer } from "@/lib/billing-data";
import { CUSTOMER_KEYS, type CustomerInput } from "@/lib/customer";

type Props = PageProps<"/admin/customers/[id]/edit">;

async function Edit({ params }: Pick<Props, "params">) {
  const { customer, message } = await getCustomer((await params).id);
  if (!customer) return <section className="adm-card"><p className="adm-empty" role="alert">{message}</p></section>;
  const start = Object.fromEntries(CUSTOMER_KEYS.map((k) => [k, customer[k]])) as CustomerInput;
  return <CustomerForm key={`${customer.id} ${customer.updated_at}`} id={customer.id} start={start} />;
}

export default function EditCustomerPage({ params }: Props) {
  return (
    <>
      <PageHead title="Edit customer" />
      <Suspense fallback={<section className="adm-card"><Loader label="Loading customer…" /></section>}><Edit params={params} /></Suspense>
    </>
  );
}
