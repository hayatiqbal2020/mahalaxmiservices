import Link from "next/link";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { Icon } from "@/components/admin/AdminShell";
import Loader from "@/components/admin/Loader";
import PageHead from "@/components/admin/PageHead";
import InvoiceFilters from "@/components/admin/InvoiceFilters";
import { requireAdmin } from "@/lib/admin";
import { searchFilters } from "@/lib/product";
import { billingMessage } from "@/lib/billing-data";
import { rupees, showDate, today } from "@/lib/gst";
import { INVOICE_STATUSES, invoiceBalance, invoiceLabel, invoiceListHref, invoiceStatus, type Invoice } from "@/lib/invoice";

type Props = PageProps<"/admin/invoices">;
const PER_PAGE = 25;
const PAGE_TOO_HIGH = "PGRST103";

type Row = Pick<Invoice, "id" | "number" | "customer_name" | "company" | "phone" | "invoice_date" | "due_date" | "grand_total" | "credited" | "paid" | "refundable" | "status">;

async function Rows({ query }: { query: { q: string; status: string; page: number } }) {
  const { supabase } = await requireAdmin();
  const from = (query.page - 1) * PER_PAGE;
  let search = supabase
    .from("invoice_balances")
    .select("id, number, customer_name, company, phone, invoice_date, due_date, grand_total, credited, paid, refundable, status", { count: "exact" });
  // The same rules as invoiceStatus().
  if (query.status === "paid") search = search.eq("status", "issued").lte("balance", 0).eq("fully_credited", false);
  else if (query.status === "credited") search = search.eq("fully_credited", true);
  else if (query.status === "refund") search = search.gt("refundable", 0);
  else if (["unpaid", "overdue", "part", "issued"].includes(query.status)) {
    search = search.eq("status", "issued").gt("balance", 0);
    if (query.status === "overdue") search = search.lt("due_date", today());
    else if (query.status !== "unpaid") search = search.gte("due_date", today());
    if (query.status === "part") search = search.gt("paid", 0);
    if (query.status === "issued") search = search.eq("paid", 0);
  } else if (query.status) search = search.eq("status", query.status);
  for (const f of searchFilters(query.q, ["number", "customer_name", "company", "phone"])) search = search.or(f);
  const { data, count, error } = await search
    .order("created_at", { ascending: false })
    .order("id", { ascending: false })
    .range(from, from + PER_PAGE - 1)
    .returns<Row[]>();

  if (error && error.code !== PAGE_TOO_HIGH)
    return <p className="adm-empty" role="alert">{billingMessage(error, "Could not load the invoices. Please try again.")}</p>;
  if (!data?.length && query.page > 1) redirect(invoiceListHref({ ...query, page: 1 }));
  if (!data?.length)
    return (
      <div className="adm-empty">
        {query.q || query.status ? (
          <>No invoices match. <Link href="/admin/invoices" className="adm-text-link">Clear search and filter</Link></>
        ) : (
          <>No invoices yet. <Link href="/admin/invoices/new" className="adm-text-link">Create your first invoice</Link></>
        )}
      </div>
    );

  const total = count ?? data.length;
  const pages = Math.ceil(total / PER_PAGE);
  return (
    <>
      <table className="adm-table adm-prod i-list">
        <thead><tr><th>Number</th><th>Customer</th><th>Date</th><th className="num">Total</th><th className="num">Balance</th><th>Status</th></tr></thead>
        <tbody>
          {data.map((inv) => {
            const status = invoiceStatus(inv);
            return (
              <tr key={inv.id}>
                <td className="p-name">
                  <Link href={`/admin/invoices/${inv.id}`}><strong>{invoiceLabel(inv)}</strong></Link>
                  <span className="adm-sub p-phone">{inv.customer_name}{inv.company && ` · ${inv.company}`}</span>
                </td>
                <td className="p-wide"><strong>{inv.customer_name}</strong><span className="adm-sub">{[inv.company, inv.phone].filter(Boolean).join(" · ")}</span></td>
                <td className="p-wide">{showDate(inv.invoice_date)}</td>
                <td className="num p-rate">{rupees(inv.grand_total)}{inv.status === "issued" && <span className="adm-sub p-phone">{inv.refundable > 0 ? `Refund ${rupees(inv.refundable)}` : `Balance ${rupees(invoiceBalance(inv))}`}</span>}</td>
                <td className="num p-wide">{inv.status === "issued" ? rupees(invoiceBalance(inv)) : "—"}{inv.refundable > 0 && <span className="adm-sub">Refund {rupees(inv.refundable)}</span>}</td>
                <td className="p-status"><span className={`pill ${status.tone}`}><i></i>{status.label}</span></td>
                <td className="p-phone p-date">{showDate(inv.invoice_date)}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <nav className="adm-pager" aria-label="Pages">
        <span>{from + 1}–{from + data.length} of {total}</span>
        {pages > 1 && (
          <span className="adm-actions">
            {query.page > 1 && <Link className="btn btn-plain" href={invoiceListHref({ ...query, page: query.page - 1 })}>Previous</Link>}
            {query.page < pages && <Link className="btn btn-plain" href={invoiceListHref({ ...query, page: query.page + 1 })}>Next</Link>}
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
    status: [...INVOICE_STATUSES.map((s) => s.value as string), "unpaid", "refund"].includes(get("status")) ? get("status") : "",
    page: /^[1-9]\d{0,5}$/.test(get("page")) ? Number(get("page")) : 1,
  };
  return (
    <>
      {params.deleted === "1" && <p className="note adm-toast ok" role="status">The draft was deleted.</p>}
      {query.status === "unpaid" && <p className="note adm-toast ok">Open an invoice and press Record payment.</p>}
      <section className="adm-card">
        <InvoiceFilters query={query} />
        <Suspense fallback={<Loader label="Loading invoices…" />}><Rows query={query} /></Suspense>
      </section>
    </>
  );
}

export default function InvoicesPage({ searchParams }: Props) {
  return (
    <div className="adm-touch">
      <PageHead
        title="Invoices"
        actions={
          <>
            <Link href="/admin/invoices/settings" className="btn btn-plain"><Icon name="gear" size={14} />Settings</Link>
            <Link href="/admin/invoices/new" className="btn btn-primary"><Icon name="plus" size={14} />New invoice</Link>
          </>
        }
      />
      <Suspense fallback={<section className="adm-card"><Loader label="Loading invoices…" /></section>}>
        <List searchParams={searchParams} />
      </Suspense>
    </div>
  );
}
