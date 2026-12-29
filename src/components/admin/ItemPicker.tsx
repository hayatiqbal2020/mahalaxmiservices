"use client";

import { useEffect, useRef, useState } from "react";
import { findProducts, type PickItem } from "@/app/admin/quotation-actions";
import { formatRupees, toPaise } from "@/lib/money";
import { checkProduct } from "@/lib/product";
import type { ItemInput } from "@/lib/quotation";
import { Icon } from "./AdminShell";
import ProductForm from "./ProductForm";

const toLine = (p: PickItem): ItemInput => ({
  product_id: p.id, name: p.name, size: p.size, description: p.description ?? "", unit: p.unit, hsn_sac: p.hsn_sac ?? "",
  quantity: "1", rate: String(p.default_rate), gst_percent: p.gst_percent === null ? "" : String(p.gst_percent),
});
const NEW_ITEM = { type: "product" };

// Pop-up to choose an item from Products & Services, or to add a new one there
// without leaving the quotation. Stays mounted only while it is open.
export default function ItemPicker({ onPick, onClose }: { onPick: (line: ItemInput) => void; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [text, setText] = useState("");
  const [found, setFound] = useState<{ q: string; items: PickItem[]; message: string } | null>(null);
  const [adding, setAdding] = useState(false);

  useEffect(() => { dialog.current?.showModal(); }, []);
  useEffect(() => {
    let current = true;
    const timer = setTimeout(async () => {
      const result = await findProducts(text).catch(() => ({ items: [], message: "Could not load your items. Please try again." }));
      if (current) setFound({ q: text, ...result });
    }, text ? 300 : 0);
    return () => { current = false; clearTimeout(timer); };
  }, [text]);

  return (
    <dialog ref={dialog} className="adm-dialog q-picker adm-touch" aria-labelledby="pick_title" onClose={onClose}>
      <div className="adm-dialog-head">
        <h2 id="pick_title">{adding ? "Add new item" : "Choose an item"}</h2>
        <button type="button" className="adm-x" aria-label="Close" onClick={() => dialog.current?.close()}><Icon name="close" /></button>
      </div>
      {adding ? (
        <ProductForm
          start={NEW_ITEM}
          onCancel={() => setAdding(false)}
          onSaved={(id, input) => {
            const { values } = checkProduct(input);
            onPick(toLine({ id, ...values, default_rate: values.default_rate as unknown as number, gst_percent: values.gst_percent as unknown as number | null }));
          }}
        />
      ) : (
        <>
          <label className="adm-find">
            <Icon name="search" size={16} />
            <input type="search" autoFocus aria-label="Search items" placeholder="Name, size or category" value={text} maxLength={80} onChange={(e) => setText(e.target.value)} />
          </label>
          <div className="q-results" aria-busy={found?.q !== text}>
            {!found && <p className="adm-loader" role="status">Loading items…</p>}
            {found?.message && <p className="note err" role="alert">{found.message}</p>}
            {found && !found.message && !found.items.length && <p className="adm-empty">{found.q ? "No active items match." : "No active items yet."}</p>}
            {found?.items.map((p) => (
              <button key={p.id} type="button" onClick={() => onPick(toLine(p))}>
                <span><strong>{p.name}</strong> {p.size}<small>{p.category}</small></span>
                <b>{formatRupees(toPaise(p.default_rate) ?? 0)}<small>per {p.unit}</small></b>
              </button>
            ))}
            {found?.items.length === 50 && <p className="adm-field-hint">Showing the first 50. Search to find others.</p>}
          </div>
          <button type="button" className="btn btn-plain" onClick={() => setAdding(true)}><Icon name="plus" size={14} />Add new item</button>
        </>
      )}
    </dialog>
  );
}
