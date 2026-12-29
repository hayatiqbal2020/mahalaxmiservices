import Link from "next/link";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { Icon } from "@/components/admin/AdminShell";
import Loader from "@/components/admin/Loader";
import PageHead from "@/components/admin/PageHead";
import ProductFilters from "@/components/admin/ProductFilters";
import ProductToggle from "@/components/admin/ProductToggle";
import { requireAdmin } from "@/lib/admin";
import { formatRupees, toPaise } from "@/lib/money";
import {
  NO_PRODUCTS_TABLE,
  PRODUCT_SORTS,
  productListHref,
  productsSetupMessage,
  productTitle,
  readProductQuery,
  searchFilters,
  typeLabel,
  type Product,
  type ProductQuery,
} from "@/lib/product";

type Props = PageProps<"/admin/products">;
const PER_PAGE = 25;
const PAGE_TOO_HIGH = "PGRST103";

const gstText = (p: Product) => (p.gst_percent === null ? "—" : `${p.gst_percent}%`);

async function Rows({ query }: { query: ProductQuery }) {
  const { supabase } = await requireAdmin();
  const sort = PRODUCT_SORTS.find((s) => s.value === query.sort) ?? PRODUCT_SORTS[0];
  const from = (query.page - 1) * PER_PAGE;

  let search = supabase.from("products").select("*", { count: "exact" });
  if (query.type) search = search.eq("type", query.type);
  if (query.category) search = search.eq("category", query.category);
  if (query.status) search = search.eq("is_active", query.status === "active");
  for (const f of searchFilters(query.q, ["name", "size", "hsn_sac"])) search = search.or(f);
  const { data, count, error } = await search
    .order(sort.column, { ascending: sort.ascending })
    .order(sort.column === "name" ? "default_rate" : "name")
    .order("id")
    .range(from, from + PER_PAGE - 1)
    .returns<Product[]>();

  if (error && error.code !== PAGE_TOO_HIGH)
    return <p className="adm-empty" role="alert">{NO_PRODUCTS_TABLE.includes(error.code) ? productsSetupMessage : "Could not load the items. Please try again."}</p>;
  if (!data?.length && query.page > 1) redirect(productListHref({ ...query, page: 1 }));
  if (!data?.length) {
    const filtered = query.q || query.type || query.category || query.status;
    return (
      <div className="adm-empty">
        {filtered ? (
          <>No items match. <Link href="/admin/products" className="adm-text-link">Clear search and filters</Link></>
        ) : (
          <>No items yet. <Link href="/admin/products/new" className="adm-text-link">Add your first item</Link></>
        )}
      </div>
    );
  }

  const total = count ?? data.length;
  const pages = Math.ceil(total / PER_PAGE);
  return (
    <>
      <table className="adm-table adm-prod">
        <thead><tr><th>Name</th><th>Type</th><th>Category</th><th>Unit</th><th className="num">Rate</th><th className="num">Wholesale</th><th className="num">GST</th><th>Status</th><th></th></tr></thead>
        <tbody>
          {data.map((p) => {
            const title = productTitle(p);
            return (
              <tr key={p.id} className={p.is_active ? undefined : "is-off"}>
                <td className="p-name">
                  <Link href={`/admin/products/${p.id}`}><strong>{p.name}</strong>{p.size && <> {p.size}</>}</Link>
                  <span className="adm-sub p-phone">{typeLabel(p.type)} · {p.category}{p.gst_percent !== null && ` · GST ${p.gst_percent}%`}</span>
                </td>
                <td className="p-wide">{typeLabel(p.type)}</td>
                <td className="p-wide">{p.category}</td>
                <td className="p-wide">{p.unit}</td>
                <td className="num p-rate">{formatRupees(toPaise(p.default_rate) ?? 0)}<span className="p-phone"> / {p.unit}</span></td>
                <td className="num p-wide">{p.wholesale_price == null ? "—" : formatRupees(toPaise(p.wholesale_price) ?? 0)}</td>
                <td className="num p-wide">{gstText(p)}</td>
                <td className="p-status"><span className={`pill ${p.is_active ? "on" : "off"}`}><i></i>{p.is_active ? "Active" : "Inactive"}</span></td>
                <td className="p-act">
                  <div className="adm-actions">
                    <Link href={`/admin/products/${p.id}/edit`} className="adm-act p-wide" aria-label={`Edit ${title}`} title="Edit"><Icon name="edit" size={15} /></Link>
                    <Link href={`/admin/products/new?copy=${p.id}`} className="adm-act p-wide" aria-label={`Duplicate ${title}`} title="Duplicate"><Icon name="copy" size={15} /></Link>
                    <ProductToggle id={p.id} title={title} active={p.is_active} />
                  </div>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <nav className="adm-pager" aria-label="Pages">
        <span>{from + 1}–{from + data.length} of {total}</span>
        {pages > 1 && (
          <span className="adm-actions">
            {query.page > 1 && <Link className="btn btn-plain" href={productListHref({ ...query, page: query.page - 1 })}>Previous</Link>}
            {query.page < pages && <Link className="btn btn-plain" href={productListHref({ ...query, page: query.page + 1 })}>Next</Link>}
          </span>
        )}
      </nav>
    </>
  );
}

async function List({ searchParams }: Pick<Props, "searchParams">) {
  const params = await searchParams;
  const query = readProductQuery(params);
  return (
    <>
      {params.deleted === "1" && <p className="note adm-toast ok" role="status">The item was deleted.</p>}
      <section className="adm-card">
        <ProductFilters query={query} />
        <Suspense fallback={<Loader label="Loading items…" />}><Rows query={query} /></Suspense>
      </section>
    </>
  );
}

export default function ProductsPage({ searchParams }: Props) {
  return (
    <div className="adm-touch">
      <PageHead
        title="Products & Services"
        actions={<Link href="/admin/products/new" className="btn btn-primary"><Icon name="plus" size={14} />New item</Link>}
      />
      <Suspense fallback={<section className="adm-card"><Loader label="Loading items…" /></section>}>
        <List searchParams={searchParams} />
      </Suspense>
    </div>
  );
}
