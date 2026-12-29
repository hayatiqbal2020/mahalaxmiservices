import Link from "next/link";
import { Suspense } from "react";
import { Icon } from "@/components/admin/AdminShell";
import DeleteProduct from "@/components/admin/DeleteProduct";
import Loader from "@/components/admin/Loader";
import PageHead from "@/components/admin/PageHead";
import ProductToggle from "@/components/admin/ProductToggle";
import { formatDate, requireAdmin } from "@/lib/admin";
import { formatRupees, toPaise } from "@/lib/money";
import { productTitle, typeLabel } from "@/lib/product";
import { getProduct } from "@/lib/product-data";

type Props = PageProps<"/admin/products/[id]">;

const Detail = ({ label, wide, children }: { label: string; wide?: boolean; children: React.ReactNode }) => (
  <div className={wide ? "wide" : undefined}><dt>{label}</dt><dd>{children}</dd></div>
);

async function Item({ params }: Props) {
  const { product: p, message } = await getProduct((await params).id);
  if (!p)
    return (
      <>
        <PageHead title="Item" actions={<Link href="/admin/products" className="btn btn-plain">Back to list</Link>} />
        <section className="adm-card"><p className="adm-empty" role="alert">{message}</p></section>
      </>
    );
  const { supabase } = await requireAdmin();
  const { data: used, error } = await supabase.rpc("product_quotation_count", { p_id: p.id });
  const count = Number(used ?? 0);
  const title = productTitle(p);
  return (
    <>
      <PageHead
        title="Item"
        actions={
          <>
            <Link href="/admin/products" className="btn btn-plain">Back to list</Link>
            <DeleteProduct id={p.id} title={title} active={p.is_active} used={count > 0} />
            <ProductToggle id={p.id} title={title} active={p.is_active} />
            <Link href={`/admin/products/new?copy=${p.id}`} className="btn btn-plain"><Icon name="copy" size={14} />Duplicate</Link>
            <Link href={`/admin/products/${p.id}/edit`} className="btn btn-primary"><Icon name="edit" size={14} />Edit</Link>
          </>
        }
      />
      <div className="adm-record">
        <section className="adm-card adm-form">
          <div className="adm-form-body">
            <div className="adm-form-head">
              <div>
                <h2>{title}</h2>
                <p>{typeLabel(p.type)} · {p.category}</p>
              </div>
              <span className={`pill ${p.is_active ? "on" : "off"}`}><i></i>{p.is_active ? "Active" : "Inactive"}</span>
            </div>
            <dl className="adm-details">
              <Detail label="Rate before GST">{formatRupees(toPaise(p.default_rate) ?? 0)} per {p.unit}</Detail>
              <Detail label="Wholesale price before GST">{p.wholesale_price == null ? "Not set" : `${formatRupees(toPaise(p.wholesale_price) ?? 0)} per ${p.unit}`}</Detail>
              <Detail label="GST">{p.gst_percent === null ? "Not set" : `${p.gst_percent}%`}</Detail>
              <Detail label="Size">{p.size || "—"}</Detail>
              <Detail label="HSN/SAC code">{p.hsn_sac || "Not set"}</Detail>
              <Detail label="Description" wide>{p.description || "—"}</Detail>
              <Detail label="Used in quotations">{error ? "Could not check" : count}</Detail>
              <Detail label="Last updated">{formatDate(p.updated_at)}</Detail>
              <Detail label="Added on">{formatDate(p.created_at)}</Detail>
            </dl>
          </div>
        </section>
      </div>
    </>
  );
}

export default function ProductPage(props: Props) {
  return (
    <div className="adm-touch">
      <Suspense fallback={<><PageHead title="Item" /><section className="adm-card"><Loader label="Loading item…" /></section></>}>
        <Item {...props} />
      </Suspense>
    </div>
  );
}
