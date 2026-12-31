"use client";

import { bounceCheque, clearCheque, reversePayment, setPaymentShare } from "@/app/admin/payment-actions";
import { today } from "@/lib/gst";
import type { PaymentState } from "@/lib/payment";
import ActionBar, { type Action } from "./ActionBar";
import { useConfirm } from "./useConfirm";
import { useShare, type WhatsappLinks } from "./useShare";

type Props = {
  id: number; label: string; state: PaymentState; amount: string; date: string; reference: string; saved: boolean;
  customer: string; phone: string; link: string; shareEnabled: boolean; whatsapp: WhatsappLinks;
};

// Everything that can be done with a saved payment, depending on its state.
export default function PaymentActions({ id, label, state, amount, date, reference, saved, customer, phone, link, shareEnabled, whatsapp }: Props) {
  const { note, setNote, pending, run, confirm, dialog } = useConfirm();
  const pdf = `/admin/payments/${id}/pdf`;
  const share = useShare({ label, word: "Receipt", pdf, customer, phone, link, setNote });
  const waiting = state === "pending";
  const live = waiting || state === "received";
  const text = note.text || (saved && live ? `${amount} is saved with receipt ${label}.` : "");

  // Most important first: the last ones move into the menu on a small screen.
  const actions: Action[] = [];
  if (live && shareEnabled) actions.push({ label: "Share on WhatsApp", icon: "whatsapp", tone: "primary", onClick: () => share.whatsapp(whatsapp) });
  if (waiting)
    actions.push(
      { label: "Cheque cleared", icon: "accept", onClick: () => confirm({
        title: "Cheque cleared?", text: `Cheque ${reference} of ${amount}. It is counted as paid from now on.`, button: "Yes, it is cleared",
        field: { label: "Date it was cleared", type: "date", value: today(), min: date, max: today(), needed: "Choose a date." },
        run: (day) => clearCheque(id, day),
      }) },
      { label: "Cheque bounced", icon: "reject", onClick: () => confirm({
        title: "Cheque bounced?", text: `Cheque ${reference} of ${amount} was not paid by the bank. The amount is due again. This cannot be undone.`, button: "Yes, it bounced", danger: true,
        field: { label: "Reason given by the bank (optional)", type: "text", value: "" },
        run: (reason) => bounceCheque(id, reason),
      }) },
    );
  if (live && share.sharePdf) actions.push({ label: "Share PDF", icon: "share", onClick: share.sharePdf });
  actions.push({ label: "Download PDF", icon: "download", href: `${pdf}?download=1`, download: true });
  if (live)
    actions.push({ label: "Reverse", icon: "revise", tone: "danger", onClick: () => confirm({
      title: `Reverse ${label}?`, text: `${amount} is taken off and is due again. The receipt stays in your records, marked REVERSED. This cannot be undone.`, button: "Reverse payment", danger: true,
      field: { label: "Reason", type: "text", value: "", needed: "Write a short reason." },
      run: (reason) => reversePayment(id, reason),
    }) });

  return (
    <>
      {text && <p className={`note adm-toast ${note.ok ? "ok" : "err"}`} role="status">{text}</p>}
      <section className="adm-card q-actions" aria-label="Actions">
        <ActionBar actions={actions} />
        {share.linkBox(shareEnabled, pending, () => run(() => setPaymentShare(id, !shareEnabled)))}
      </section>
      {share.dialog}
      {dialog}
    </>
  );
}
