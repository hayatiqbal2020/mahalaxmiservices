"use client";

import { convertQuotation } from "@/app/admin/invoice-actions";
import { copyQuotation, deleteQuotation, setQuotationShare, setQuotationStatus } from "@/app/admin/quotation-actions";
import ActionBar, { type Action } from "./ActionBar";
import { useConfirm } from "./useConfirm";
import { useShare } from "./useShare";

// Everything that can be done with a saved quotation, depending on its status.
export default function QuotationActions({
  id, label, customer, status, total, gstMissing, phone, whatsapp, whatsappAnyone, link, shareEnabled, invoice,
}: {
  id: number; label: string; customer: string; status: string; total: string; gstMissing: boolean;
  phone: string; whatsapp: string; whatsappAnyone: string; link: string; shareEnabled: boolean;
  invoice: { id: number; label: string; draft: boolean } | null; // already made from this quotation
}) {
  const { note, setNote, pending, run, confirm, dialog } = useConfirm();

  const draft = status === "draft";
  const open = status === "sent" || status === "expired";
  const canShare = !gstMissing && status !== "superseded" && status !== "rejected";
  const markSent = () => setQuotationStatus(id, "sent");
  // The app cannot know whether the message was really sent, so it asks.
  const afterSharing = () => {
    if (draft) confirm({ title: "Mark as sent?", text: `Did you send ${label}? Once it is marked as sent it can no longer be edited, only revised.`, button: "Yes, mark as sent", run: markSent });
  };

  const share = useShare({
    label, word: "Quotation", pdf: `/admin/quotations/${id}/pdf`, customer, phone, link, setNote, onShared: afterSharing,
  });

  // Most important first: the last ones move into the menu on a small screen.
  const actions: Action[] = [];
  if (invoice) actions.push({ label: `Open invoice ${invoice.label}`, icon: "receipt", tone: "primary", href: `/admin/invoices/${invoice.id}` });
  if (status === "accepted" && !invoice)
    actions.push({ label: pending ? "Please wait…" : "Convert to invoice", icon: "receipt", tone: "primary", disabled: pending, onClick: () => run(() => convertQuotation(id), (newId) => `/admin/invoices/${newId}/edit`) });
  if (status === "accepted" && (!invoice || invoice.draft))
    actions.push({ label: "Record advance", icon: "rupee", href: `/admin/payments/new?quotation=${id}` });
  if (draft) actions.push({ label: "Edit", icon: "edit", tone: canShare ? undefined : "primary", href: `/admin/quotations/${id}/edit` });
  if (canShare && shareEnabled)
    actions.push({ label: "Share on WhatsApp", icon: "whatsapp", tone: status === "accepted" ? undefined : "primary", onClick: () => share.whatsapp({ known: whatsapp, anyone: whatsappAnyone }) });
  if (canShare && share.sharePdf) actions.push({ label: "Share PDF", icon: "share", onClick: share.sharePdf });
  actions.push({ label: "Download PDF", icon: "download", href: `/admin/quotations/${id}/pdf?download=1`, download: true });
  if (draft && !gstMissing)
    actions.push({ label: "Mark as sent", icon: "send", onClick: () => confirm({ title: "Mark as sent?", text: `${label} can no longer be edited after this, only revised.`, button: "Mark as sent", run: markSent }) });
  if (open)
    actions.push(
      { label: "Accepted", icon: "accept", onClick: () => confirm({ title: "Mark as accepted?", text: `${customer} accepted ${label} for ${total}. This cannot be changed later.`, button: "Mark as accepted", run: () => setQuotationStatus(id, "accepted") }) },
      { label: "Rejected", icon: "reject", onClick: () => confirm({ title: "Mark as rejected?", text: `${customer} did not accept ${label}. This cannot be changed later.`, button: "Mark as rejected", danger: true, run: () => setQuotationStatus(id, "rejected") }) },
      { label: "Revise", icon: "revise", onClick: () => confirm({ title: "Revise this quotation?", text: `A new draft with the same number is made for you to edit. ${label} stays readable and is marked Superseded.`, button: "Revise", run: () => copyQuotation(id, "revise"), to: (newId) => `/admin/quotations/${newId}/edit` }) },
    );
  actions.push({ label: "Duplicate", icon: "copy", disabled: pending, onClick: () => run(() => copyQuotation(id, "duplicate"), (newId) => `/admin/quotations/${newId}/edit`) });
  if (draft)
    actions.push({ label: "Delete", icon: "trash", tone: "danger", onClick: () => confirm({ title: `Delete ${label}?`, text: "This draft will be deleted permanently. Its number will not be used again.", button: "Delete", danger: true, run: () => deleteQuotation(id), to: () => "/admin/quotations?deleted=1" }) });

  return (
    <>
      {note.text && <p className={`note adm-toast ${note.ok ? "ok" : "err"}`} role="status">{note.text}</p>}
      {gstMissing && draft && <p className="note adm-toast warn">Some items or charges have no GST %. Open Edit and fill them in before you share or send this quotation.</p>}
      <section className="adm-card q-actions" aria-label="Actions">
        <ActionBar actions={actions} />
        {!gstMissing && share.linkBox(shareEnabled, pending, () => run(() => setQuotationShare(id, !shareEnabled)))}
      </section>

      {share.dialog}
      {dialog}
    </>
  );
}
