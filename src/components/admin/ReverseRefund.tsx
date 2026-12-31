"use client";

import { reverseRefund } from "@/app/admin/payment-actions";
import { useConfirm } from "./useConfirm";

export default function ReverseRefund({ id, amount }: { id: number; amount: string }) {
  const { note, pending, confirm, dialog } = useConfirm();
  return (
    <>
      {note.text && <span role="status">{note.text}</span>}
      <button type="button" className="q-textbtn danger" disabled={pending} onClick={() => confirm({
        title: "Reverse this refund?", text: `Use this when the refund of ${amount} was a mistake or did not reach the customer. The amount is to be refunded again. This cannot be undone.`,
        button: "Reverse refund", danger: true,
        field: { label: "Reason", type: "text", value: "", needed: "Write a short reason." },
        run: (reason) => reverseRefund(id, reason),
      })}>Reverse</button>
      {dialog}
    </>
  );
}
