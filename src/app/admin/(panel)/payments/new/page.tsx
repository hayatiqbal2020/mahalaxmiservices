import Link from "next/link";
import { Suspense } from "react";
import Loader from "@/components/admin/Loader";
import PageHead from "@/components/admin/PageHead";
import PaymentForm from "@/components/admin/PaymentForm";
import { getPaymentTarget } from "@/lib/billing-data";
import { invoiceListHref } from "@/lib/invoice";

type Props = PageProps<"/admin/payments/new">;

// ?invoice=5 is a payment for invoice 5, ?quotation=5 an advance for quotation 5.
async function Start({ searchParams }: Pick<Props, "searchParams">) {
  const { target, message } = await getPaymentTarget(await searchParams);
  if (!target)
    return (
      <section className="adm-card"><div className="adm-empty" role="alert">
        {message} <Link href={invoiceListHref({ status: "unpaid" })} className="adm-text-link">See unpaid invoices</Link>
      </div></section>
    );
  return <PaymentForm key={`${target.invoice}-${target.quotation}`} target={target} />;
}

export default function NewPaymentPage({ searchParams }: Props) {
  return (
    <div className="adm-touch">
      <PageHead title="Record payment" />
      <Suspense fallback={<section className="adm-card"><Loader /></section>}><Start searchParams={searchParams} /></Suspense>
    </div>
  );
}
