"use client";

import { unstable_rethrow } from "next/navigation";
import { useEffect, useRef, useState, useTransition } from "react";
import { deleteProduct, setProductActive } from "@/app/admin/product-actions";
import { usedMessage } from "@/lib/product";
import { Icon } from "./AdminShell";

// Delete button with a confirmation box. An item that a quotation uses cannot
// be deleted: the box says why and offers Deactivate instead.
export default function DeleteProduct({ id, title, active, used }: { id: number; title: string; active: boolean; used: boolean }) {
  const [error, setError] = useState("");
  const [pending, startTransition] = useTransition();
  const dialog = useRef<HTMLDialogElement>(null);
  const blocked = used || error === usedMessage;

  // Next.js keeps a page's state after leaving it; come back with the box closed.
  useEffect(() => {
    const box = dialog.current;
    return () => box?.close();
  }, []);

  function run(work: () => Promise<{ ok: boolean; message: string }>) {
    setError("");
    startTransition(async () => {
      const result = await work().catch((e) => {
        unstable_rethrow(e); // the redirect to the list
        return { ok: false, message: "Something went wrong. Please try again." };
      });
      if (result?.ok) dialog.current?.close();
      else setError(result?.message ?? "");
    });
  }

  return (
    <>
      <button type="button" className="btn btn-danger-plain" onClick={() => { setError(""); dialog.current?.showModal(); }}>
        <Icon name="trash" size={14} />Delete
      </button>
      <dialog ref={dialog} className="adm-dialog adm-touch" role="alertdialog" aria-labelledby="delp_title" aria-describedby="delp_text">
        <div className="adm-confirm">
          <h2 id="delp_title">{blocked ? "This item cannot be deleted" : "Delete this item?"}</h2>
          <p id="delp_text">
            {blocked ? usedMessage : <><strong>{title}</strong> will be deleted permanently. This cannot be undone.</>}
          </p>
          {error && error !== usedMessage && <p className="note err" role="alert">{error}</p>}
          <div className="adm-dialog-btns">
            <button type="button" className="btn btn-plain" disabled={pending} autoFocus onClick={() => dialog.current?.close()}>{blocked && !active ? "Close" : "Cancel"}</button>
            {!blocked && <button type="button" className="btn btn-danger" disabled={pending} onClick={() => run(() => deleteProduct(id))}>{pending ? "Deleting…" : "Delete"}</button>}
            {blocked && active && <button type="button" className="btn btn-primary" disabled={pending} onClick={() => run(() => setProductActive(id, false))}>{pending ? "Saving…" : "Deactivate"}</button>}
          </div>
        </div>
      </dialog>
    </>
  );
}
