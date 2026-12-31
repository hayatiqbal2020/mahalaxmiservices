import Link from "next/link";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { Icon } from "@/components/admin/AdminShell";
import CustomerFilters from "@/components/admin/CustomerFilters";
import Loader from "@/components/admin/Loader";
import PageHead from "@/components/admin/PageHead";
import { requireAdmin } from "@/lib/admin";
import { billingMessage } from "@/lib/billing-data";
import { customerListHref, type Customer } from "@/lib/customer";
import { searchFilters } from "@/lib/product";

type Props = PageProps<"/admin/customers">;
const PER_PAGE = 25;
const PAGE_TOO_HIGH = "PGRST103";

async function Rows({ query }: { query: { q: string; page: number } }) {
  const { supabase } = await requireAdmin();
  const from = (query.page - 1) * PER_PAGE;
  let search = supabase.from("customers").select("id, name, company, phone, state, gstin", { count: "exact" });
  // A phone number is found however it was typed.
  const digits = /^[\d\s+()-]+$/.test(query.q) ? query.q.replace(/\D/g, "") : "";
  if (digits.length >= 4) search = search.like("phone_key", `%${digits.slice(-10)}%`);
  else for (const f of searchFilters(query.q, ["name", "company", "phone", "gstin"])) search = search.or(f);
  const { data, count, error } = await search.order("name").order("id").range(from, from + PER_PAGE - 1).returns<Customer[]>();

  if (error && error.code !== PAGE_TOO_HIGH)
    return <p className="adm-empty" role="alert">{billingMessage(error, "Could not load the customers. Please try again.")}</p>;
  if (!data?.length && query.page > 1) redirect(customerListHref({ ...query, page: 1 }));
  if (!data?.length)
    return (
      <div className="adm-empty">
        {query.q ? (
          <>No customers match. <Link href="/admin/customers" className="adm-text-link">Clear search</Link></>
        ) : (
          <>No customers yet. <Link href="/admin/customers/link" className="adm-text-link">Add them from your quotations</Link></>
        )}
      </div>
    );

  const total = count ?? data.length;
  return (
    <>
      <table className="adm-table adm-prod">
        <thead><tr><th>Name</th><th>Phone</th><th>State</th><th>GSTIN</th></tr></thead>
        <tbody>
          {data.map((c) => (
            <tr key={c.id}>
              <td className="p-name">
                <Link href={`/admin/customers/${c.id}`}><strong>{c.name}</strong></Link>
                {c.company && <span className="adm-sub">{c.company}</span>}
              </td>
              <td className="c-phone">{c.phone ? <a href={`tel:${c.phone}`}>{c.phone}</a> : "—"}</td>
              <td className="p-wide">{c.state}</td>
              <td className="p-wide">{c.gstin || "—"}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <nav className="adm-pager" aria-label="Pages">
        <span>{from + 1}–{from + data.length} of {total}</span>
        <span className="adm-actions">
          {query.page > 1 && <Link className="btn btn-plain" href={customerListHref({ ...query, page: query.page - 1 })}>Previous</Link>}
          {from + data.length < total && <Link className="btn btn-plain" href={customerListHref({ ...query, page: query.page + 1 })}>Next</Link>}
        </span>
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
      <CustomerFilters query={query} />
      <Suspense fallback={<Loader label="Loading customers…" />}><Rows query={query} /></Suspense>
    </section>
  );
}

export default function CustomersPage({ searchParams }: Props) {
  return (
    <div className="adm-touch">
      <PageHead
        title="Customers"
        actions={
          <>
            <Link href="/admin/customers/link" className="btn btn-plain"><Icon name="quote" size={14} />Link quotations</Link>
            <Link href="/admin/customers/new" className="btn btn-primary"><Icon name="plus" size={14} />New customer</Link>
          </>
        }
      />
      <Suspense fallback={<section className="adm-card"><Loader label="Loading customers…" /></section>}>
        <List searchParams={searchParams} />
      </Suspense>
    </div>
  );
}
