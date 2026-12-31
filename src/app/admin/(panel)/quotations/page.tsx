import Link from "next/link";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { Icon } from "@/components/admin/AdminShell";
import Loader from "@/components/admin/Loader";
import PageHead from "@/components/admin/PageHead";
import QuotationFilters from "@/components/admin/QuotationFilters";
import { requireAdmin } from "@/lib/admin";
import { searchFilters } from "@/lib/product";
import { QUOTATION_STATUSES, quotationLabel, quotationListHref, quotationStatus, rupees, showDate, today, type Quotation } from "@/lib/quotation";
import { loadMessage } from "@/lib/quotation-data";
import { type ViewSummary } from "@/lib/quotation-views";
import { viewsRecorded } from "@/lib/supabase/server";

type Props = PageProps<"/admin/quotations">;
const PER_PAGE = 25;
const PAGE_TOO_HIGH = "PGRST103";

type Row = Pick<Quotation, "id" | "number" | "revision" | "customer_name" | "company" | "phone" | "quote_date" | "valid_until" | "grand_total" | "status">;

// Whether the customer opened the link. Says nothing when that is not known.
function Seen({ status, summary }: { status: string; summary?: ViewSummary }) {
  if (summary?.last_at) return <span className="adm-sub">Viewed</span>;
  return status === "sent" && summary?.tracked && viewsRecorded ? <span className="adm-sub">Not opened yet</span> : null;
}

async function Rows({ query }: { query: { q: string; status: string; page: number } }) {
  const { supabase } = await requireAdmin();
  const from = (query.page - 1) * PER_PAGE;
  let search = supabase
    .from("quotations")
    .select("id, number, revision, customer_name, company, phone, quote_date, valid_until, grand_total, status", { count: "exact" });
  if (query.status === "expired") search = search.eq("status", "sent").lt("valid_until", today());
  else if (query.status === "sent") search = search.eq("status", "sent").gte("valid_until", today());
  else if (query.status) search = search.eq("status", query.status);
  else search = search.neq("status", "superseded"); // replaced versions only when asked for
  for (const f of searchFilters(query.q, ["number", "customer_name", "company", "phone"])) search = search.or(f);
  const { data, count, error } = await search
    .order("created_at", { ascending: false })
    .order("id", { ascending: false })
    .range(from, from + PER_PAGE - 1)
    .returns<Row[]>();

  if (error && error.code !== PAGE_TOO_HIGH)
    return <p className="adm-empty" role="alert">{loadMessage(error, "Could not load the quotations. Please try again.")}</p>;
  if (!data?.length && query.page > 1) redirect(quotationListHref({ ...query, page: 1 }));
  if (!data?.length)
    return (
      <div className="adm-empty">
        {query.q || query.status ? (
          <>No quotations match. <Link href="/admin/quotations" className="adm-text-link">Clear search and filter</Link></>
        ) : (
          <>No quotations yet. <Link href="/admin/quotations/new" className="adm-text-link">Create your first quotation</Link></>
        )}
      </div>
    );

  // Left out when supabase/011_quotation_views.sql has not been run yet.
  const views = await supabase.rpc("quotation_view_summary", { p_ids: data.map((q) => q.id) });
  const seen = new Map(((views.data ?? []) as ViewSummary[]).map((s) => [s.quotation_id, s]));
  const total = count ?? data.length;
  const pages = Math.ceil(total / PER_PAGE);
  return (
    <>
      <table className="adm-table adm-prod">
        <thead><tr><th>Number</th><th>Customer</th><th>Date</th><th className="num">Grand total</th><th>Status</th></tr></thead>
        <tbody>
          {data.map((q) => {
            const status = quotationStatus(q);
            return (
              <tr key={q.id}>
                <td className="p-name">
                  <Link href={`/admin/quotations/${q.id}`}><strong>{quotationLabel(q)}</strong></Link>
                  <span className="adm-sub p-phone">{q.customer_name}{q.company && ` · ${q.company}`}</span>
                </td>
                <td className="p-wide"><strong>{q.customer_name}</strong><span className="adm-sub">{[q.company, q.phone].filter(Boolean).join(" · ")}</span></td>
                <td className="p-wide">{showDate(q.quote_date)}</td>
                <td className="num p-rate">{rupees(q.grand_total)}</td>
                <td className="p-status"><span className={`pill ${status.tone}`}><i></i>{status.label}</span><Seen status={status.value} summary={seen.get(q.id)} /></td>
                <td className="p-phone p-date">{showDate(q.quote_date)}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <nav className="adm-pager" aria-label="Pages">
        <span>{from + 1}–{from + data.length} of {total}</span>
        {pages > 1 && (
          <span className="adm-actions">
            {query.page > 1 && <Link className="btn btn-plain" href={quotationListHref({ ...query, page: query.page - 1 })}>Previous</Link>}
            {query.page < pages && <Link className="btn btn-plain" href={quotationListHref({ ...query, page: query.page + 1 })}>Next</Link>}
          </span>
        )}
      </nav>
    </>
  );
}

async function List({ searchParams }: Pick<Props, "searchParams">) {
  const params = await searchParams;
  const get = (k: string) => (typeof params[k] === "string" ? (params[k] as string) : "");
  const query = {
    q: get("q").replace(/\s+/g, " ").trim().slice(0, 80),
    status: QUOTATION_STATUSES.some((s) => s.value === get("status")) ? get("status") : "",
    page: /^[1-9]\d{0,5}$/.test(get("page")) ? Number(get("page")) : 1,
  };
  return (
    <>
      {params.deleted === "1" && <p className="note adm-toast ok" role="status">The draft was deleted.</p>}
      <section className="adm-card">
        <QuotationFilters query={query} />
        <Suspense fallback={<Loader label="Loading quotations…" />}><Rows query={query} /></Suspense>
      </section>
    </>
  );
}

export default function QuotationsPage({ searchParams }: Props) {
  return (
    <div className="adm-touch">
      <PageHead
        title="Quotations"
        actions={
          <>
            <Link href="/admin/quotations/settings" className="btn btn-plain"><Icon name="gear" size={14} />Settings</Link>
            <Link href="/admin/quotations/new" className="btn btn-primary"><Icon name="plus" size={14} />New quotation</Link>
          </>
        }
      />
      <Suspense fallback={<section className="adm-card"><Loader label="Loading quotations…" /></section>}>
        <List searchParams={searchParams} />
      </Suspense>
    </div>
  );
}
