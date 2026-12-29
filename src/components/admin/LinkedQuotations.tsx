import Link from "next/link";
import { requireAdmin } from "@/lib/admin";
import { quotationLabel, quotationStatus, rupees, showDate, type Quotation } from "@/lib/quotation";
import { loadMessage } from "@/lib/quotation-data";

// The quotations made from one enquiry, on that enquiry's page.
export default async function LinkedQuotations({ enquiryId }: { enquiryId: number }) {
  const { supabase } = await requireAdmin();
  const { data, error } = await supabase
    .from("quotations")
    .select("id, number, revision, status, quote_date, valid_until, grand_total")
    .eq("enquiry_id", enquiryId)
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
          </li>
        );
      })}
    </ol>
  );
}
