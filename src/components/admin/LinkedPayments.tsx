import Link from "next/link";
import { requireAdmin } from "@/lib/admin";
import { billingMessage } from "@/lib/billing-data";
import { rupees, showDate } from "@/lib/gst";
import { methodOf, paidFor, paymentState, type Payment } from "@/lib/payment";

// The payments of one invoice, quotation (advances) or customer, on that page.
export default async function LinkedPayments({ by, id }: { by: "invoice_id" | "quotation_id" | "customer_id"; id: number }) {
  const { supabase } = await requireAdmin();
  const { data, error } = await supabase
    .from("payments")
    .select("id, number, amount, payment_date, method, state, invoice_id, quotation_id, invoice_number, quotation_number")
    .eq(by, id)
    .order("id", { ascending: false })
    .returns<Payment[]>();
  if (error) return <p className="q-notes">{billingMessage(error, "Could not load the payments.")}</p>;
  if (!data?.length) return <p className="q-notes">{by === "quotation_id" ? "No advance received." : "No payments yet."}</p>;
  return (
    <ol className="q-history">
      {data.map((p) => {
        const state = paymentState(p.state);
        return (
          <li key={p.id}>
            <div>
              <Link href={`/admin/payments/${p.id}`}>{p.number}</Link>
              <span className={`pill ${state.tone}`}><i></i>{state.label}</span>
            </div>
            <p>{rupees(p.amount)} · {methodOf(p.method).label} · {showDate(p.payment_date)}</p>
            {by === "customer_id" ? <p>{paidFor(p)}</p> : by === "invoice_id" && p.quotation_id && <p>Advance</p>}
          </li>
        );
      })}
    </ol>
  );
}
