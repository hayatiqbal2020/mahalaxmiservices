import { Suspense } from "react";
import Loader from "@/components/admin/Loader";
import PageHead from "@/components/admin/PageHead";
import ProductForm from "@/components/admin/ProductForm";
import { getProduct, toInput } from "@/lib/product-data";

type Props = PageProps<"/admin/products/[id]/edit">;

async function Edit({ params }: Pick<Props, "params">) {
  const { product, message } = await getProduct((await params).id);
  if (!product) return <section className="adm-card"><p className="adm-empty" role="alert">{message}</p></section>;
  return <ProductForm key={`${product.id} ${product.updated_at}`} id={product.id} start={toInput(product)} />;
}

export default function EditProductPage({ params }: Props) {
  return (
    <>
      <PageHead title="Edit item" />
      <Suspense fallback={<section className="adm-card"><Loader label="Loading item…" /></section>}><Edit params={params} /></Suspense>
    </>
  );
}
