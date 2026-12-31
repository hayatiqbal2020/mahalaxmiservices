"use client";

import { useCallback } from "react";
import { saveInvoice } from "@/app/admin/invoice-actions";
import { addDays, isDate, today, type Business } from "@/lib/gst";
import { checkInvoice, gstType, type GstType, type InvoiceInput } from "@/lib/invoice";
import type { LinkedCustomer } from "./CustomerSuggest";
import DocumentForm from "./DocumentForm";

type Props = {
  id: number | null; start: InvoiceInput; business: Business; type: GstType; dueDays: number;
  customer?: LinkedCustomer | null; quotation?: string; // the number of the quotation it was made from
};

export default function InvoiceForm({ id, start, business, type, dueDays, customer, quotation }: Props) {
  const check = useCallback((input: InvoiceInput) => checkInvoice(input, business, type), [business, type]);
  const regular = type === "regular";
  return (
    <DocumentForm
      id={id} start={start} customer={customer} home="/admin/invoices" word="invoice"
      gstOn={regular} hsnNeeded={regular} gstNeeded="Needed to issue" stateField="place_of_supply" stateLabel="Place of supply (state)"
      termsHint="The usual terms can be set once in Invoices → Settings."
      check={check}
      save={(input) => saveInvoice(id, input)}
      intro={() => `${quotation ? `From quotation ${quotation}. ` : ""}This will be a ${gstType(type).title}. It gets its number when you issue it.`}
      // The due date moves along with the invoice date, unless it was changed by hand.
      follow={(name, value, f) =>
        name === "invoice_date" && isDate(value) && (!isDate(f.invoice_date) || f.due_date === addDays(f.invoice_date, dueDays))
          ? { due_date: addDays(value, dueDays) } : {}}
      details={({ field }) => (
        <>
          <div className="q-two">
            {field("invoice_date", "Invoice date", { type: "date", max: today() })}
            {field("due_date", "Due date", { type: "date" })}
          </div>
          <div className="q-two">
            {field("po_number", "PO number (optional)", { maxLength: 60 })}
            {field("po_date", "PO date (optional)", { type: "date" })}
          </div>
        </>
      )}
    />
  );
}
