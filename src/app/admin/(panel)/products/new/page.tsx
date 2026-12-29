import { Suspense } from "react";
import Loader from "@/components/admin/Loader";
import PageHead from "@/components/admin/PageHead";
import ProductForm from "@/components/admin/ProductForm";
import { getProduct, toInput } from "@/lib/product-data";

type Props = PageProps<"/admin/products/new">;
const EMPTY = { type: "product" };

// ?copy=12 fills the form from item 12, to quickly add another size.
async function Start({ searchParams }: Pick<Props, "searchParams">) {
  const { copy } = await searchParams;
  const { product, message } = copy ? await getProduct(copy) : { product: null, message: "" };
  return (
    <>
      {message && <p className="note adm-toast err" role="alert">{message}</p>}
      {product && <p className="note adm-toast ok" role="status">Copied from {product.name} {product.size}. Change the size or name, then save.</p>}
      <ProductForm key={product?.id ?? "new"} start={product ? toInput(product) : EMPTY} />
    </>
  );
}

export default function NewProductPage({ searchParams }: Props) {
  return (
    <>
      <PageHead title="New item" />
      <Suspense fallback={<section className="adm-card"><Loader /></section>}><Start searchParams={searchParams} /></Suspense>
    </>
  );
}
