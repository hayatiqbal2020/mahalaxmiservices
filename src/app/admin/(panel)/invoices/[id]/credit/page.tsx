import Link from "next/link";
import { Suspense } from "react";
import CreditForm from "@/components/admin/CreditForm";
import Loader from "@/components/admin/Loader";
import PageHead from "@/components/admin/PageHead";
import { getCredited, getInvoice } from "@/lib/billing-data";
import { creditLines } from "@/lib/credit";
import { idOrNull } from "@/lib/gst";
import type { InvoiceItem } from "@/lib/invoice";

type Props = PageProps<"/admin/invoices/[id]/credit">;

async function Start({ params }: Pick<Props, "params">) {
  const { id } = await params;
  const [{ invoice, items, message }, { done, message: doneMessage }] = await Promise.all([getInvoice(id), getCredited(idOrNull(Number(id)) ?? 0)]);
  const problem = !invoice || !done ? message || doneMessage
    : invoice.status !== "issued" ? "Only an issued invoice can have a credit note."
    : invoice.credited >= invoice.grand_total ? "This invoice is already fully credited." : "";
  if (!invoice || !done || problem)
    return (
      <section className="adm-card"><div className="adm-empty" role="alert">
        {problem} <Link href="/admin/invoices" className="adm-text-link">See all invoices</Link>
      </div></section>
    );
  return <CreditForm key={invoice.id} invoice={invoice} lines={creditLines(invoice, items as (InvoiceItem & { id: number })[], done)} />;
}

export default function NewCreditNotePage({ params }: Props) {
  return (
    <div className="adm-touch">
      <PageHead title="New credit note" />
      <Suspense fallback={<section className="adm-card"><Loader /></section>}><Start params={params} /></Suspense>
    </div>
  );
}
