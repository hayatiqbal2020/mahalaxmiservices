"use client";

import { cancelInvoice, deleteInvoice, duplicateInvoice, issueInvoice, setInvoiceShare } from "@/app/admin/invoice-actions";
import ActionBar, { type Action } from "./ActionBar";
import { useConfirm } from "./useConfirm";
import { useShare, type WhatsappLinks } from "./useShare";

type Props = {
  id: number; label: string; status: "draft" | "issued" | "cancelled"; summary: string; blocked: string;
  payable: boolean; // something is still to be paid
  refund: boolean; // something is to be given back
  creditable: boolean; // not everything is credited yet
  keep: string; // why it cannot be cancelled now, if so
  copies: boolean; // a tax invoice has three copies
  customer: string; phone: string; link: string; shareEnabled: boolean;
  whatsapp: WhatsappLinks; reminder: WhatsappLinks | null; // a reminder only when it is overdue
};

// Everything that can be done with a saved invoice, depending on its status.
// `blocked` says what a draft still needs before it can be issued.
export default function InvoiceActions({ id, label, status, summary, blocked, payable, refund, creditable, keep, copies, customer, phone, link, shareEnabled, whatsapp, reminder }: Props) {
  const { note, setNote, pending, run, confirm, dialog } = useConfirm();
  const draft = status === "draft";
  const issued = status === "issued";
  const pdf = `/admin/invoices/${id}/pdf`;
  const share = useShare({ label, word: "Invoice", pdf, customer, phone, link, setNote });
  const issue = () => confirm({
    title: "Issue this invoice?",
    text: `${summary}. It gets the next invoice number and is locked: it can no longer be edited or deleted.`,
    button: "Issue invoice",
    run: () => issueInvoice(id),
    then: (result) => result.code === "BL003" ? {
      title: "Use an earlier date?",
      text: "You already issued an invoice with a later date, so the numbers and dates will not be in the same order. Issue it with this date anyway?",
      button: "Yes, issue it",
      run: () => issueInvoice(id, true),
    } : undefined,
  });
  const cancel = () => keep ? setNote({ ok: false, text: keep }) : confirm({
    title: `Cancel ${label}?`,
    text: `${summary}. It keeps its number, is marked CANCELLED, and nothing is due on it. This cannot be undone.`,
    button: "Cancel invoice", danger: true,
    field: { label: "Reason", type: "text", value: "", needed: "Write a short reason." },
    run: (reason) => cancelInvoice(id, reason),
  });

  // Most important first: the last ones move into the menu on a small screen.
  const actions: Action[] = [];
  if (draft && !blocked) actions.push({ label: "Issue invoice", icon: "accept", tone: "primary", onClick: issue });
  if (draft) actions.push({ label: "Edit", icon: "edit", tone: blocked ? "primary" : undefined, href: `/admin/invoices/${id}/edit` });
  if (payable) actions.push({ label: "Record payment", icon: "rupee", tone: "primary", href: `/admin/payments/new?invoice=${id}` });
  if (refund) actions.push({ label: "Record refund", icon: "revise", tone: "primary", href: `/admin/invoices/${id}/refund` });
  if (issued && shareEnabled) actions.push({ label: "Share on WhatsApp", icon: "whatsapp", tone: payable || refund ? undefined : "primary", onClick: () => share.whatsapp(whatsapp) });
  if (reminder && shareEnabled) actions.push({ label: "Send reminder", icon: "bell", onClick: () => share.whatsapp(reminder) });
  if (issued && share.sharePdf) actions.push({ label: "Share PDF", icon: "share", onClick: share.sharePdf });
  actions.push({ label: draft ? "Download draft PDF" : "Download PDF", icon: "download", href: `${pdf}?download=1`, download: true });
  if (creditable) actions.push({ label: "Credit note", icon: "credit", href: `/admin/invoices/${id}/credit` });
  if (!draft && copies) actions.push({ label: "All 3 copies", icon: "files", href: `${pdf}?copies=all&download=1`, download: true });
  actions.push({ label: "Duplicate", icon: "copy", disabled: pending, onClick: () => run(() => duplicateInvoice(id), (newId) => `/admin/invoices/${newId}/edit`) });
  if (issued) actions.push({ label: "Cancel invoice", icon: "reject", tone: "danger", onClick: cancel });
  if (draft)
    actions.push({ label: "Delete", icon: "trash", tone: "danger", onClick: () => confirm({ title: `Delete ${label}?`, text: "This draft will be deleted permanently. It has no invoice number yet, so no number is lost.", button: "Delete", danger: true, run: () => deleteInvoice(id), to: () => "/admin/invoices?deleted=1" }) });

  return (
    <>
      {note.text && <p className={`note adm-toast ${note.ok ? "ok" : "err"}`} role="status">{note.text}</p>}
      {blocked && <p className="note adm-toast warn">{blocked}</p>}
      <section className="adm-card q-actions" aria-label="Actions">
        <ActionBar actions={actions} />
        {!draft && share.linkBox(shareEnabled, pending, () => run(() => setInvoiceShare(id, !shareEnabled)))}
      </section>
      {share.dialog}
      {dialog}
    </>
  );
}
