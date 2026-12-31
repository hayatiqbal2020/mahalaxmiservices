"use client";

import { useCallback } from "react";
import { saveQuotation } from "@/app/admin/quotation-actions";
import { ENQUIRY_SERVICES } from "@/lib/enquiry-status";
import { checkQuotation, type Business, type QuotationInput } from "@/lib/quotation";
import type { LinkedCustomer } from "./CustomerSuggest";
import DocumentForm from "./DocumentForm";

type Props = { id: number | null; start: QuotationInput; business: Business; customer?: LinkedCustomer | null };

export default function QuotationForm({ id, start, business, customer }: Props) {
  const check = useCallback((input: QuotationInput) => checkQuotation(input, business), [business]);
  return (
    <DocumentForm
      id={id} start={start} customer={customer} home="/admin/quotations" word="quotation"
      gstOn={Boolean(business.gstin)} gstNeeded="Needed to send" stateField="customer_state" stateLabel="State"
      termsHint="The usual terms can be set once in Quotations → Settings."
      check={check}
      save={(input) => saveQuotation(id, input)}
      intro={({ fields, change }) => fields.enquiry_id ? (
        <>From enquiry #{fields.enquiry_id}, which becomes “Quoted” when you mark this as sent. <button type="button" className="q-textbtn" onClick={() => change(() => ({ enquiry_id: null }))}>Remove link</button></>
      ) : "Who this quotation is for."}
      details={({ field }) => (
        <>
          {field("service", "Service (optional)", { maxLength: 120, list: "q_services" }, { hint: "Used in the WhatsApp message." })}
          <datalist id="q_services">{ENQUIRY_SERVICES.map((s) => <option key={s} value={s} />)}</datalist>
          <div className="q-two">
            {field("quote_date", "Quotation date", { type: "date" })}
            {field("valid_until", "Valid until", { type: "date" })}
          </div>
        </>
      )}
    />
  );
}
