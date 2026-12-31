import Link from "next/link";
import { requireAdmin } from "@/lib/admin";
import { billingMessage } from "@/lib/billing-data";
import { kindOf, type CreditNote } from "@/lib/credit";
import { rupees, showDate } from "@/lib/gst";

// The credit notes of one invoice or customer, on that page.
export default async function LinkedCredits({ by, id }: { by: "invoice_id" | "customer_id"; id: number }) {
  const { supabase } = await requireAdmin();
  const { data, error } = await supabase
    .from("credit_notes")
    .select("id, number, grand_total, credit_date, kind, invoice_number")
    .eq(by, id)
    .order("id", { ascending: false })
    .returns<CreditNote[]>();
  if (error) return <p className="q-notes">{billingMessage(error, "Could not load the credit notes.")}</p>;
  if (!data?.length) return <p className="q-notes">No credit notes.</p>;
  return (
    <ol className="q-history">
      {data.map((c) => (
        <li key={c.id}>
          <div><Link href={`/admin/credit-notes/${c.id}`}>{c.number}</Link></div>
          <p>{rupees(c.grand_total)} · {kindOf(c.kind).label} · {showDate(c.credit_date)}</p>
          {by === "customer_id" && <p>Invoice {c.invoice_number}</p>}
        </li>
      ))}
    </ol>
  );
}
