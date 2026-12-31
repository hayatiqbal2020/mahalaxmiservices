import Link from "next/link";
import { Suspense } from "react";
import Loader from "@/components/admin/Loader";
import PageHead from "@/components/admin/PageHead";
import PaymentForm from "@/components/admin/PaymentForm";
import { getRefundTarget } from "@/lib/billing-data";

type Props = PageProps<"/admin/invoices/[id]/refund">;

async function Start({ params }: Pick<Props, "params">) {
  const { id } = await params;
  const { target, message } = await getRefundTarget(id);
  if (!target)
    return (
      <section className="adm-card"><div className="adm-empty" role="alert">
        {message} <Link href="/admin/invoices" className="adm-text-link">See all invoices</Link>
      </div></section>
    );
  return <PaymentForm key={target.invoice} target={target} />;
}

export default function RefundPage({ params }: Props) {
  return (
    <div className="adm-touch">
      <PageHead title="Record refund" />
      <Suspense fallback={<section className="adm-card"><Loader /></section>}><Start params={params} /></Suspense>
    </div>
  );
}
