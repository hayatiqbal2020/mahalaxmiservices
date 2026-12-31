import Link from "next/link";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { Icon } from "@/components/admin/AdminShell";
import Loader from "@/components/admin/Loader";
import PageHead from "@/components/admin/PageHead";
import PaymentFilters from "@/components/admin/PaymentFilters";
import { requireAdmin } from "@/lib/admin";
import { billingMessage } from "@/lib/billing-data";
import { rupees, showDate } from "@/lib/gst";
import { invoiceListHref } from "@/lib/invoice";
import { methodOf, METHODS, PAYMENT_STATES, paymentListHref, paymentState, type Payment } from "@/lib/payment";
import { searchFilters } from "@/lib/product";

type Props = PageProps<"/admin/payments">;
const PER_PAGE = 25;
const PAGE_TOO_HIGH = "PGRST103";
const UNPAID = invoiceListHref({ status: "unpaid" });

type Row = Pick<Payment, "id" | "number" | "customer_name" | "company" | "phone" | "payment_date" | "method" | "reference" | "amount" | "state" | "invoice_number" | "quotation_number">;

async function Rows({ query }: { query: { q: string; method: string; status: string; page: number } }) {
  const { supabase } = await requireAdmin();
  const from = (query.page - 1) * PER_PAGE;
  let search = supabase
    .from("payments")
    .select("id, number, customer_name, company, phone, payment_date, method, reference, amount, state, invoice_number, quotation_number", { count: "exact" });
  if (query.method) search = search.eq("method", query.method);
  if (query.status) search = search.eq("state", query.status);
  for (const f of searchFilters(query.q, ["number", "invoice_number", "quotation_number", "customer_name", "company", "phone", "reference"])) search = search.or(f);
  const { data, count, error } = await search.order("id", { ascending: false }).range(from, from + PER_PAGE - 1).returns<Row[]>();

  if (error && error.code !== PAGE_TOO_HIGH)
    return <p className="adm-empty" role="alert">{billingMessage(error, "Could not load the payments. Please try again.")}</p>;
  if (!data?.length && query.page > 1) redirect(paymentListHref({ ...query, page: 1 }));
  if (!data?.length)
    return (
      <div className="adm-empty">
        {query.q || query.method || query.status
          ? <>No payments match. <Link href="/admin/payments" className="adm-text-link">Clear search and filters</Link></>
          : <>No payments yet. <Link href={UNPAID} className="adm-text-link">Open an unpaid invoice to record one</Link></>}
      </div>
    );

  const total = count ?? data.length;
  const pages = Math.ceil(total / PER_PAGE);
  return (
    <>
      <table className="adm-table adm-prod i-list">
        <thead><tr><th>Receipt</th><th>Customer</th><th>For</th><th>Date</th><th>Paid by</th><th className="num">Amount</th><th>Status</th></tr></thead>
        <tbody>
          {data.map((p) => {
            const state = paymentState(p.state);
            return (
              <tr key={p.id}>
                <td className="p-name">
                  <Link href={`/admin/payments/${p.id}`}><strong>{p.number}</strong></Link>
                  <span className="adm-sub p-phone">{p.customer_name}{p.company && ` · ${p.company}`}</span>
                </td>
                <td className="p-wide"><strong>{p.customer_name}</strong><span className="adm-sub">{[p.company, p.phone].filter(Boolean).join(" · ")}</span></td>
                <td className="p-wide">{p.invoice_number || p.quotation_number}{p.quotation_number && <span className="adm-sub">Advance</span>}</td>
                <td className="p-wide">{showDate(p.payment_date)}</td>
                <td className="p-wide">{methodOf(p.method).label}<span className="adm-sub">{p.reference}</span></td>
                <td className="num p-rate">{rupees(p.amount)}<span className="adm-sub p-phone">{methodOf(p.method).label}</span></td>
                <td className="p-status"><span className={`pill ${state.tone}`}><i></i>{state.label}</span></td>
                <td className="p-phone p-date">{showDate(p.payment_date)}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <nav className="adm-pager" aria-label="Pages">
        <span>{from + 1}–{from + data.length} of {total}</span>
        {pages > 1 && (
          <span className="adm-actions">
            {query.page > 1 && <Link className="btn btn-plain" href={paymentListHref({ ...query, page: query.page - 1 })}>Previous</Link>}
            {query.page < pages && <Link className="btn btn-plain" href={paymentListHref({ ...query, page: query.page + 1 })}>Next</Link>}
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
    method: METHODS.some((m) => m.value === get("method")) ? get("method") : "",
    status: PAYMENT_STATES.some((s) => s.value === get("status")) ? get("status") : "",
    page: /^[1-9]\d{0,5}$/.test(get("page")) ? Number(get("page")) : 1,
  };
  return (
    <section className="adm-card">
      <PaymentFilters query={query} />
      <Suspense fallback={<Loader label="Loading payments…" />}><Rows query={query} /></Suspense>
    </section>
  );
}

export default function PaymentsPage({ searchParams }: Props) {
  return (
    <div className="adm-touch">
      <PageHead title="Payments" actions={<Link href={UNPAID} className="btn btn-primary"><Icon name="plus" size={14} />Record payment</Link>} />
      <Suspense fallback={<section className="adm-card"><Loader label="Loading payments…" /></section>}>
        <List searchParams={searchParams} />
      </Suspense>
    </div>
  );
}
