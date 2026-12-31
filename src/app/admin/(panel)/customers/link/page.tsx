import Link from "next/link";
import { Suspense } from "react";
import LinkQuotation from "@/components/admin/LinkQuotation";
import Loader from "@/components/admin/Loader";
import PageHead from "@/components/admin/PageHead";
import { requireAdmin } from "@/lib/admin";
import { billingMessage } from "@/lib/billing-data";
import type { CustomerMatch } from "@/lib/customer";
import { quotationLabel, rupees, showDate } from "@/lib/quotation";

type Props = PageProps<"/admin/customers/link">;
const PER_PAGE = 20;
type Row = {
  id: number; number: string; revision: number; customer_name: string; company: string; phone: string; quote_date: string;
  grand_total: number; matches: CustomerMatch[]; total: number;
};

// Quotations made before there was a customer list, each with the customers it
// may belong to. The admin decides one by one; nothing is linked by itself.
async function Review({ searchParams }: Pick<Props, "searchParams">) {
  const { page: raw } = await searchParams;
  const page = typeof raw === "string" && /^[1-9]\d{0,5}$/.test(raw) ? Number(raw) : 1;
  const { supabase } = await requireAdmin();
  const { data, error } = await supabase.rpc("unlinked_quotations", { p_limit: PER_PAGE, p_offset: (page - 1) * PER_PAGE });
  if (error) return <p className="adm-empty" role="alert">{billingMessage(error, "Could not load the quotations. Please try again.")}</p>;
  const rows = (data ?? []) as Row[];
  if (!rows.length)
    return page > 1
      ? <p className="adm-empty">Nothing on this page. <Link href="/admin/customers/link" className="adm-text-link">Go to the first page</Link></p>
      : <p className="adm-empty">All quotations have a customer. <Link href="/admin/customers" className="adm-text-link">See your customers</Link></p>;
  const shown = (page - 1) * PER_PAGE + rows.length;
  return (
    <>
      <ul className="c-review">
        {rows.map((q) => (
          <li key={q.id}>
            <div>
              <strong>{q.customer_name}</strong>{q.company && ` · ${q.company}`}
              <p>{q.phone}</p>
              <p><Link href={`/admin/quotations/${q.id}`}>{quotationLabel(q)}</Link> · {showDate(q.quote_date)} · {rupees(q.grand_total)}</p>
            </div>
            <LinkQuotation id={q.id} label={quotationLabel(q)} matches={q.matches} />
          </li>
        ))}
      </ul>
      <nav className="adm-pager" aria-label="Pages">
        <span>{rows[0].total} without a customer</span>
        <span className="adm-actions">
          {page > 1 && <Link className="btn btn-plain" href={`/admin/customers/link?page=${page - 1}`}>Previous</Link>}
          {shown < rows[0].total && <Link className="btn btn-plain" href={`/admin/customers/link?page=${page + 1}`}>Next</Link>}
        </span>
      </nav>
    </>
  );
}

export default function LinkQuotationsPage({ searchParams }: Props) {
  return (
    <div className="adm-touch">
      <PageHead title="Link quotations" actions={<Link href="/admin/customers" className="btn btn-plain">Back to customers</Link>} />
      <p className="adm-hint">Choose the customer for each quotation. People can share a phone number, so check the name first. What is printed on the quotation does not change.</p>
      <section className="adm-card">
        <Suspense fallback={<Loader label="Loading quotations…" />}><Review searchParams={searchParams} /></Suspense>
      </section>
    </div>
  );
}
