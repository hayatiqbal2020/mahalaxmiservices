"use client";

import { unstable_rethrow } from "next/navigation";
import { useEffect, useState, useTransition } from "react";
import { deleteEnquiry } from "@/app/admin/actions";

// The box that asks before an enquiry is deleted; the page opens it through
// `dialog`. Once deleted, the server action sends the admin back to the list.
export default function DeleteEnquiry({ id, name, dialog }: { id: number; name: string; dialog: React.RefObject<HTMLDialogElement | null> }) {
  const [error, setError] = useState("");
  const [pending, startTransition] = useTransition();

  // Next.js keeps a page's state after leaving it; come back with the box closed.
  useEffect(() => {
    const box = dialog.current;
    return () => box?.close();
  }, [dialog]);

  function onDelete() {
    setError("");
    startTransition(async () => {
      const result = await deleteEnquiry(id).catch((e) => {
        unstable_rethrow(e); // the redirect to the list
        return { ok: false, message: "Something went wrong. Please try again." };
      });
      setError(result.message);
    });
  }

  return (
    <dialog ref={dialog} className="adm-dialog" role="alertdialog" aria-labelledby="del_title" aria-describedby="del_text" onClose={() => setError("")}>
      <div className="adm-confirm">
        <h2 id="del_title">Delete enquiry #{id}?</h2>
        <p id="del_text">
          The enquiry from <strong>{name}</strong>, including your notes, will be deleted permanently. This cannot be undone.
        </p>
        {error && <p className="note err" role="alert">{error}</p>}
        <div className="adm-dialog-btns">
          <button type="button" className="btn btn-plain" disabled={pending} autoFocus onClick={() => dialog.current?.close()}>Cancel</button>
          <button type="button" className="btn btn-danger" disabled={pending} onClick={onDelete}>{pending ? "Deleting…" : "Delete"}</button>
        </div>
      </div>
    </dialog>
  );
}
