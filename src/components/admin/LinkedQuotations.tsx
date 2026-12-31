import Link from "next/link";
import { requireAdmin } from "@/lib/admin";
import { quotationLabel, quotationStatus, rupees, showDate, type Quotation } from "@/lib/quotation";
import { loadMessage } from "@/lib/quotation-data";
import { UnlinkQuotation } from "./LinkQuotation";

// The quotations made from one enquiry or for one customer, on that page.
export default async function LinkedQuotations({ by, id }: { by: "enquiry_id" | "customer_id"; id: number }) {
  const { supabase } = await requireAdmin();
  const { data, error } = await supabase
    .from("quotations")
    .select("id, number, revision, status, quote_date, valid_until, grand_total")
    .eq(by, id)
    .order("id", { ascending: false })
    .returns<Quotation[]>();
  if (error) return <p className="q-notes">{loadMessage(error, "Could not load the quotations.")}</p>;
  if (!data?.length) return <p className="q-notes">No quotations yet.</p>;
  return (
    <ol className="q-history">
      {data.map((q) => {
        const status = quotationStatus(q);
        return (
          <li key={q.id}>
            <div>
              <Link href={`/admin/quotations/${q.id}`}>{quotationLabel(q)}</Link>
              <span className={`pill ${status.tone}`}><i></i>{status.label}</span>
            </div>
            <p>{rupees(q.grand_total)} · {showDate(q.quote_date)}</p>
            {by === "customer_id" && q.status !== "superseded" && <UnlinkQuotation id={q.id} label={quotationLabel(q)} />}
          </li>
        );
      })}
    </ol>
  );
}
