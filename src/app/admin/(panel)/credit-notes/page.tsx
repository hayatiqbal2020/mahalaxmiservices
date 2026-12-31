import Link from "next/link";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import CreditFilters from "@/components/admin/CreditFilters";
import Loader from "@/components/admin/Loader";
import PageHead from "@/components/admin/PageHead";
import { requireAdmin } from "@/lib/admin";
import { billingMessage } from "@/lib/billing-data";
import { creditListHref, kindOf, type CreditNote } from "@/lib/credit";
import { rupees, showDate } from "@/lib/gst";
import { searchFilters } from "@/lib/product";

type Props = PageProps<"/admin/credit-notes">;
const PER_PAGE = 25;
const PAGE_TOO_HIGH = "PGRST103";

type Row = Pick<CreditNote, "id" | "number" | "customer_name" | "company" | "phone" | "credit_date" | "kind" | "reason" | "grand_total" | "invoice_number">;

async function Rows({ query }: { query: { q: string; page: number } }) {
  const { supabase } = await requireAdmin();
  const from = (query.page - 1) * PER_PAGE;
  let search = supabase.from("credit_notes").select("id, number, customer_name, company, phone, credit_date, kind, reason, grand_total, invoice_number", { count: "exact" });
  for (const f of searchFilters(query.q, ["number", "invoice_number", "customer_name", "company", "phone"])) search = search.or(f);
  const { data, count, error } = await search.order("id", { ascending: false }).range(from, from + PER_PAGE - 1).returns<Row[]>();

  if (error && error.code !== PAGE_TOO_HIGH)
    return <p className="adm-empty" role="alert">{billingMessage(error, "Could not load the credit notes. Please try again.")}</p>;
  if (!data?.length && query.page > 1) redirect(creditListHref({ ...query, page: 1 }));
  if (!data?.length)
    return (
      <div className="adm-empty">
        {query.q
          ? <>No credit notes match. <Link href="/admin/credit-notes" className="adm-text-link">Clear search</Link></>
          : <>No credit notes yet. To make one, open an issued invoice and press Credit note. <Link href="/admin/invoices" className="adm-text-link">Open invoices</Link></>}
      </div>
    );

  const total = count ?? data.length;
  const pages = Math.ceil(total / PER_PAGE);
  return (
    <>
      <table className="adm-table adm-prod i-list">
        <thead><tr><th>Credit note</th><th>Customer</th><th>Invoice</th><th>Date</th><th>Type</th><th className="num">Amount</th></tr></thead>
        <tbody>
          {data.map((c) => (
            <tr key={c.id}>
              <td className="p-name">
                <Link href={`/admin/credit-notes/${c.id}`}><strong>{c.number}</strong></Link>
                <span className="adm-sub p-phone">{c.customer_name}{c.company && ` · ${c.company}`}</span>
              </td>
              <td className="p-wide"><strong>{c.customer_name}</strong><span className="adm-sub">{[c.company, c.phone].filter(Boolean).join(" · ")}</span></td>
              <td className="p-wide">{c.invoice_number}</td>
              <td className="p-wide">{showDate(c.credit_date)}</td>
              <td className="p-wide">{kindOf(c.kind).label}<span className="adm-sub">{c.reason}</span></td>
              <td className="num p-rate">{rupees(c.grand_total)}</td>
              <td className="p-phone p-status">{c.invoice_number}</td>
              <td className="p-phone p-date">{showDate(c.credit_date)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <nav className="adm-pager" aria-label="Pages">
        <span>{from + 1}–{from + data.length} of {total}</span>
        {pages > 1 && (
          <span className="adm-actions">
            {query.page > 1 && <Link className="btn btn-plain" href={creditListHref({ ...query, page: query.page - 1 })}>Previous</Link>}
            {query.page < pages && <Link className="btn btn-plain" href={creditListHref({ ...query, page: query.page + 1 })}>Next</Link>}
          </span>
        )}
      </nav>
    </>
  );
}

async function List({ searchParams }: Pick<Props, "searchParams">) {
  const { q, page } = await searchParams;
  const query = {
    q: typeof q === "string" ? q.replace(/\s+/g, " ").trim().slice(0, 80) : "",
    page: typeof page === "string" && /^[1-9]\d{0,5}$/.test(page) ? Number(page) : 1,
  };
  return (
    <section className="adm-card">
      <CreditFilters query={query} />
      <Suspense fallback={<Loader label="Loading credit notes…" />}><Rows query={query} /></Suspense>
    </section>
  );
}

export default function CreditNotesPage({ searchParams }: Props) {
  return (
    <div className="adm-touch">
      <PageHead title="Credit Notes" />
      <Suspense fallback={<section className="adm-card"><Loader label="Loading credit notes…" /></section>}><List searchParams={searchParams} /></Suspense>
    </div>
  );
}
