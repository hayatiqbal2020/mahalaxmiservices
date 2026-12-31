"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { listProducts, type PickItem } from "@/app/admin/quotation-actions";
import { formatRupees, toPaise } from "@/lib/money";
import { checkProduct, matchItems } from "@/lib/product";
import type { ItemInput } from "@/lib/quotation";
import { Icon } from "./AdminShell";
import ProductForm from "./ProductForm";

const toLine = (p: PickItem): ItemInput => ({
  product_id: p.id, name: p.name, size: p.size, description: p.description ?? "", unit: p.unit, hsn_sac: p.hsn_sac ?? "",
  quantity: "1", rate: String(p.default_rate), gst_percent: p.gst_percent === null ? "" : String(p.gst_percent),
});
const NEW_ITEM = { type: "product" };
const SHOWN = 50;

// Loads the items once, as soon as the form is on screen, and keeps them until
// the page is left or reloaded. `reload` gets them again.
export function useItems() {
  const [found, setFound] = useState<{ items: PickItem[]; message: string } | null>(null);
  const loading = useRef(false);
  const reload = useCallback(async () => {
    if (loading.current) return;
    loading.current = true;
    const result = await listProducts().catch(() => ({ items: [], message: "Could not load your items. Please try again." }));
    loading.current = false;
    setFound(result);
  }, []);
  useEffect(() => { void reload(); }, [reload]);
  return { found, reload };
}

// Pop-up to choose an item from Products & Services, or to add a new one there
// without leaving the quotation. Stays mounted only while it is open.
type Props = ReturnType<typeof useItems> & { onPick: (line: ItemInput) => void; onClose: () => void };
export default function ItemPicker({ found, reload, onPick, onClose }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [text, setText] = useState("");
  const [adding, setAdding] = useState(false);

  const matches = matchItems(found?.items ?? [], text);

  useEffect(() => { dialog.current?.showModal(); }, []);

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
            void reload(); // so the new item is in the list next time
            onPick(toLine({ id, ...values, default_rate: values.default_rate as unknown as number, gst_percent: values.gst_percent as unknown as number | null }));
          }}
        />
      ) : (
        <>
          <label className="adm-find">
            <Icon name="search" size={16} />
            <input type="search" autoFocus aria-label="Search items" placeholder="Name, size or category" value={text} maxLength={80} onChange={(e) => setText(e.target.value)} />
          </label>
          <div className="q-results">
            {!found && <p className="adm-loader" role="status">Loading items…</p>}
            {found?.message && <p className="note err" role="alert">{found.message} <button type="button" className="q-textbtn" onClick={reload}>Try again</button></p>}
            {found && !found.message && !matches.length && <p className="adm-empty">{found.items.length ? "No active items match." : "No active items yet."}</p>}
            {matches.slice(0, SHOWN).map((p) => (
              <button key={p.id} type="button" onClick={() => onPick(toLine(p))}>
                <span><strong>{p.name}</strong> {p.size}<small>{p.category}</small></span>
                <b>{formatRupees(toPaise(p.default_rate) ?? 0)}<small>per {p.unit}</small></b>
              </button>
            ))}
            {matches.length > SHOWN && <p className="adm-field-hint">Showing the first {SHOWN}. Search to find others.</p>}
          </div>
          <button type="button" className="btn btn-plain" onClick={() => setAdding(true)}><Icon name="plus" size={14} />Add new item</button>
        </>
      )}
    </dialog>
  );
}
