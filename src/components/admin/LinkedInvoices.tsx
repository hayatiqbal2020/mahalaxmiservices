import Link from "next/link";
import { requireAdmin } from "@/lib/admin";
import { billingMessage } from "@/lib/billing-data";
import { rupees, showDate } from "@/lib/gst";
import { invoiceBalance, invoiceLabel, invoiceStatus, type Invoice } from "@/lib/invoice";

// The invoices made from one quotation or for one customer, on that page.
export default async function LinkedInvoices({ by, id }: { by: "quotation_id" | "customer_id"; id: number }) {
  const { supabase } = await requireAdmin();
  const { data, error } = await supabase
    .from("invoice_balances")
    .select("id, number, status, invoice_date, due_date, grand_total, credited, paid, refundable")
    .eq(by, id)
    .order("id", { ascending: false })
    .returns<Invoice[]>();
  if (error) return <p className="q-notes">{billingMessage(error, "Could not load the invoices.")}</p>;
  if (!data?.length) return <p className="q-notes">No invoices yet.</p>;
  return (
    <ol className="q-history">
      {data.map((inv) => {
        const status = invoiceStatus(inv);
        return (
          <li key={inv.id}>
            <div>
              <Link href={`/admin/invoices/${inv.id}`}>{invoiceLabel(inv)}</Link>
              <span className={`pill ${status.tone}`}><i></i>{status.label}</span>
            </div>
            <p>{rupees(inv.grand_total)} · {showDate(inv.invoice_date)}{inv.status === "issued" && inv.paid + inv.credited > 0 && invoiceBalance(inv) > 0 && ` · Balance ${rupees(invoiceBalance(inv))}`}</p>
            {inv.refundable > 0 && <p><strong>To be refunded: {rupees(inv.refundable)}</strong></p>}
          </li>
        );
      })}
    </ol>
  );
}
