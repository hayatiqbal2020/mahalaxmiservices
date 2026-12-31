import { formatDate, requireAdmin } from "@/lib/admin";
import { billingMessage } from "@/lib/billing-data";
import { rupees, showDate } from "@/lib/gst";
import { methodOf } from "@/lib/payment";
import ReverseRefund from "./ReverseRefund";

type Refund = { id: number; amount: number; payment_date: string; method: string; reference: string; note: string; reversed_at: string | null };
type Activity = { id: number; document_id: number; at: string; user_name: string; action: string; reason: string };

// The money given back on one invoice. Shows nothing when there is none.
export default async function LinkedRefunds({ id }: { id: number }) {
  const { supabase } = await requireAdmin();
  const { data, error } = await supabase
    .from("refunds").select("id, amount, payment_date, method, reference, note, reversed_at").eq("invoice_id", id).order("id", { ascending: false }).returns<Refund[]>();
  if (error) return <p className="q-notes">{billingMessage(error, "Could not load the refunds.")}</p>;
  if (!data.length) return null;
  const { data: log } = await supabase
    .from("activity_log").select("id, document_id, at, user_name, action, reason").eq("document", "refund").in("document_id", data.map((r) => r.id)).order("id").returns<Activity[]>();
  return (
    <>
      <h3 className="r-heading">Refunds</h3>
      <ol className="q-history">
        {data.map((r) => (
          <li key={r.id}>
            <div>
              <strong>{rupees(r.amount)}</strong>
              {r.reversed_at ? <span className="pill off"><i></i>Reversed</span> : <ReverseRefund id={r.id} amount={rupees(r.amount)} />}
            </div>
            <p>{methodOf(r.method).label}{r.reference && ` · ${r.reference}`} · {showDate(r.payment_date)}</p>
            {r.note && <p>Internal note: {r.note}</p>}
            {(log ?? []).filter((a) => a.document_id === r.id).map((a) => (
              <p key={a.id}>{a.action === "reversed" ? "Reversed" : "Recorded"} {formatDate(a.at)}{a.user_name && ` by ${a.user_name}`}{a.reason && `. Reason: ${a.reason}`}</p>
            ))}
          </li>
        ))}
      </ol>
    </>
  );
}
