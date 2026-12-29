"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useSyncExternalStore, useTransition } from "react";
import { copyQuotation, deleteQuotation, setQuotationShare, setQuotationStatus, type QuotationResult } from "@/app/admin/quotation-actions";
import { Icon } from "./AdminShell";

type Ask = { title: string; text: string; button: string; danger?: boolean; run: () => Promise<QuotationResult>; to?: (id?: number) => string };

// Phones that can send a PDF file straight to another app.
const canSharePdf = () =>
  matchMedia("(pointer: coarse)").matches &&
  Boolean(navigator.canShare?.({ files: [new File([""], "a.pdf", { type: "application/pdf" })] }));

// Everything that can be done with a saved quotation, depending on its status.
export default function QuotationActions({
  id, label, customer, status, total, gstMissing, phone, whatsapp, whatsappAnyone, link, shareEnabled,
}: {
  id: number; label: string; customer: string; status: string; total: string; gstMissing: boolean;
  phone: string; whatsapp: string; whatsappAnyone: string; link: string; shareEnabled: boolean;
}) {
  const router = useRouter();
  const dialog = useRef<HTMLDialogElement>(null);
  const sendTo = useRef<HTMLDialogElement>(null);
  const [ask, setAsk] = useState<Ask | null>(null);
  const [note, setNote] = useState({ ok: true, text: "" });
  const [pending, startTransition] = useTransition();
  const busy = useRef(false);
  const pdf = useRef<File | null>(null);
  const filesOk = useSyncExternalStore(() => () => {}, canSharePdf, () => false);

  // Next.js keeps a page's state after leaving it; come back to a clean page.
  useEffect(() => {
    const boxes = [dialog.current, sendTo.current];
    return () => {
      boxes.forEach((box) => box?.close());
      setNote({ ok: true, text: "" });
    };
  }, []);

  function run(work: Ask["run"], to?: Ask["to"]) {
    if (busy.current) return;
    busy.current = true;
    startTransition(async () => {
      const result: QuotationResult = await work().catch(() => ({ ok: false, message: "Something went wrong. Please try again." }));
      busy.current = false;
      dialog.current?.close();
      if (result.ok && to) return router.push(to(result.id));
      setNote({ ok: result.ok, text: result.message });
    });
  }
  function confirm(next: Ask) {
    setNote({ ok: true, text: "" });
    setAsk(next);
    dialog.current?.showModal();
  }

  const draft = status === "draft";
  const open = status === "sent" || status === "expired";
  const canShare = !gstMissing && status !== "superseded" && status !== "rejected";
  const markSent = () => setQuotationStatus(id, "sent");
  // The app cannot know whether the message was really sent, so it asks.
  const afterSharing = () => {
    if (draft) confirm({ title: "Mark as sent?", text: `Did you send ${label}? Once it is marked as sent it can no longer be edited, only revised.`, button: "Yes, mark as sent", run: markSent });
  };

  const openedWhatsapp = () => {
    sendTo.current?.close();
    afterSharing();
  };

  async function sharePdf() {
    try {
      if (!pdf.current) {
        const response = await fetch(`/admin/quotations/${id}/pdf`);
        if (!response.ok) throw new Error();
        pdf.current = new File([await response.blob()], `${label.replace(/\s+/g, "-")}.pdf`, { type: "application/pdf" });
      }
      await navigator.share({ files: [pdf.current], title: `Quotation ${label}` });
      afterSharing();
    } catch (e) {
      const name = e instanceof Error ? e.name : "";
      if (name === "AbortError") return; // closed without sharing
      setNote({ ok: false, text: name === "NotAllowedError" ? "The PDF is ready. Tap Share PDF once more." : "Could not share the PDF. Use Download PDF instead." });
    }
  }

  async function copyLink() {
    const copied = await navigator.clipboard.writeText(link).then(() => true, () => false);
    setNote({ ok: copied, text: copied ? "Link copied." : "Could not copy. Press and hold the link to copy it." });
  }

  return (
    <>
      {note.text && <p className={`note adm-toast ${note.ok ? "ok" : "err"}`} role="status">{note.text}</p>}
      {gstMissing && draft && <p className="note adm-toast warn">Some items or charges have no GST %. Open Edit and fill them in before you share or send this quotation.</p>}
      <section className="adm-card q-actions" aria-label="Actions">
        <div className="adm-actions">
          {draft && <Link href={`/admin/quotations/${id}/edit`} className={`btn ${canShare ? "btn-plain" : "btn-primary"}`}><Icon name="edit" size={14} />Edit</Link>}
          {canShare && shareEnabled && <button type="button" className="btn btn-primary" onClick={() => { setNote({ ok: true, text: "" }); sendTo.current?.showModal(); }}>Share on WhatsApp</button>}
          {canShare && filesOk && <button type="button" className="btn btn-plain" onClick={sharePdf}>Share PDF</button>}
          <a href={`/admin/quotations/${id}/pdf?download=1`} className="btn btn-plain">Download PDF</a>
          {draft && !gstMissing && <button type="button" className="btn btn-plain" onClick={() => confirm({ title: "Mark as sent?", text: `${label} can no longer be edited after this, only revised.`, button: "Mark as sent", run: markSent })}>Mark as sent</button>}
          {open && (
            <>
              <button type="button" className="btn btn-plain" onClick={() => confirm({ title: "Mark as accepted?", text: `${customer} accepted ${label} for ${total}. This cannot be changed later.`, button: "Mark as accepted", run: () => setQuotationStatus(id, "accepted") })}>Accepted</button>
              <button type="button" className="btn btn-plain" onClick={() => confirm({ title: "Mark as rejected?", text: `${customer} did not accept ${label}. This cannot be changed later.`, button: "Mark as rejected", danger: true, run: () => setQuotationStatus(id, "rejected") })}>Rejected</button>
              <button type="button" className="btn btn-plain" onClick={() => confirm({ title: "Revise this quotation?", text: `A new draft with the same number is made for you to edit. ${label} stays readable and is marked Superseded.`, button: "Revise", run: () => copyQuotation(id, "revise"), to: (newId) => `/admin/quotations/${newId}/edit` })}>Revise</button>
            </>
          )}
          <button type="button" className="btn btn-plain" disabled={pending} onClick={() => run(() => copyQuotation(id, "duplicate"), (newId) => `/admin/quotations/${newId}/edit`)}><Icon name="copy" size={14} />Duplicate</button>
          {draft && <button type="button" className="btn btn-danger-plain" onClick={() => confirm({ title: `Delete ${label}?`, text: "This draft will be deleted permanently. Its number will not be used again.", button: "Delete", danger: true, run: () => deleteQuotation(id), to: () => "/admin/quotations?deleted=1" })}><Icon name="trash" size={14} />Delete</button>}
        </div>
        {!gstMissing && (
          <div className="q-link">
            <div>
              <strong>Customer link</strong>
              <p>{shareEnabled ? <a href={`/${link.split("/").slice(3).join("/")}`} target="_blank" rel="noopener noreferrer">{link}</a> : "Off. Nobody can open this quotation without logging in."}</p>
            </div>
            <div className="adm-actions">
              {shareEnabled && <button type="button" className="btn btn-plain" onClick={copyLink}>Copy</button>}
              <button type="button" className="btn btn-plain" disabled={pending} onClick={() => run(() => setQuotationShare(id, !shareEnabled))}>{shareEnabled ? "Turn off" : "Turn on"}</button>
            </div>
          </div>
        )}
      </section>

      <dialog ref={sendTo} className="adm-dialog adm-touch" aria-labelledby="qs_title" aria-describedby="qs_text">
        <div className="adm-confirm">
          <h2 id="qs_title">Who do you want to send it to?</h2>
          <p id="qs_text">WhatsApp opens with the message ready. Nothing is sent until you press send there.</p>
          <div className="q-send">
            {phone && <a href={whatsapp} target="_blank" rel="noopener noreferrer" className="btn btn-primary" onClick={openedWhatsapp}>{customer} ({phone})</a>}
            <a href={whatsappAnyone} target="_blank" rel="noopener noreferrer" className={`btn ${phone ? "btn-plain" : "btn-primary"}`} onClick={openedWhatsapp}>Choose another contact</a>
            <button type="button" className="btn btn-plain" onClick={() => sendTo.current?.close()}>Cancel</button>
          </div>
        </div>
      </dialog>

      <dialog ref={dialog} className="adm-dialog adm-touch" role="alertdialog" aria-labelledby="qa_title" aria-describedby="qa_text">
        <div className="adm-confirm">
          <h2 id="qa_title">{ask?.title}</h2>
          <p id="qa_text">{ask?.text}</p>
          <div className="adm-dialog-btns">
            <button type="button" className="btn btn-plain" disabled={pending} autoFocus onClick={() => dialog.current?.close()}>Not now</button>
            <button type="button" className={`btn ${ask?.danger ? "btn-danger" : "btn-primary"}`} disabled={pending} onClick={() => ask && run(ask.run, ask.to)}>{pending ? "Please wait…" : ask?.button}</button>
          </div>
        </div>
      </dialog>
    </>
  );
}
