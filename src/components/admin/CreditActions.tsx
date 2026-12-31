"use client";

import { setCreditNoteShare } from "@/app/admin/credit-actions";
import ActionBar, { type Action } from "./ActionBar";
import { useConfirm } from "./useConfirm";
import { useShare, type WhatsappLinks } from "./useShare";

type Props = {
  id: number; label: string; saved: boolean; invoice: number; refund: boolean;
  customer: string; phone: string; link: string; shareEnabled: boolean; whatsapp: WhatsappLinks;
};

// What can be done with a credit note. It is locked, so only sharing.
export default function CreditActions({ id, label, saved, invoice, refund, customer, phone, link, shareEnabled, whatsapp }: Props) {
  const { note, setNote, pending, run, dialog } = useConfirm();
  const pdf = `/admin/credit-notes/${id}/pdf`;
  const share = useShare({ label, word: "Credit note", pdf, customer, phone, link, setNote });
  const text = note.text || (saved ? `Credit note ${label} is made.` : "");
  const actions: Action[] = [];
  if (shareEnabled) actions.push({ label: "Share on WhatsApp", icon: "whatsapp", tone: "primary", onClick: () => share.whatsapp(whatsapp) });
  if (refund) actions.push({ label: "Record refund", icon: "revise", href: `/admin/invoices/${invoice}/refund` });
  if (share.sharePdf) actions.push({ label: "Share PDF", icon: "share", onClick: share.sharePdf });
  actions.push(
    { label: "Download PDF", icon: "download", href: `${pdf}?download=1`, download: true },
    { label: "Open invoice", icon: "receipt", href: `/admin/invoices/${invoice}` },
  );
  return (
    <>
      {text && <p className={`note adm-toast ${note.ok ? "ok" : "err"}`} role="status">{text}</p>}
      <section className="adm-card q-actions" aria-label="Actions">
        <ActionBar actions={actions} />
        {share.linkBox(shareEnabled, pending, () => run(() => setCreditNoteShare(id, !shareEnabled)))}
      </section>
      {share.dialog}
      {dialog}
    </>
  );
}
