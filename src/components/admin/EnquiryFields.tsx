import { useId } from "react";
import type { Enquiry } from "@/lib/admin";
import { ENQUIRY_SERVICES, ENQUIRY_SOURCES, ENQUIRY_STATUSES } from "@/lib/enquiry-status";

type Values = Omit<Enquiry, "id" | "created_at" | "updated_at">;

// The boxes for editing an enquiry, or for adding one when no record is given.
export default function EnquiryFields({ record }: { record?: Values }) {
  const id = useId(); // a hidden copy of another form may be on the page
  return (
    <>
      <div className="adm-fields">
        <div className="field wide">
          <label htmlFor={`${id}name`}>Customer name</label>
          <input id={`${id}name`} name="name" type="text" required maxLength={120} defaultValue={record?.name} autoFocus />
        </div>
        <div className="field">
          <label htmlFor={`${id}phone`}>Phone</label>
          <input id={`${id}phone`} name="phone" type="tel" required minLength={5} maxLength={20} defaultValue={record?.phone} />
        </div>
        <div className="field">
          <label htmlFor={`${id}email`}>Email (optional)</label>
          <input id={`${id}email`} name="email" type="email" maxLength={200} defaultValue={record?.email ?? ""} />
        </div>
        <div className="field">
          <label htmlFor={`${id}source`}>Enquiry source</label>
          <select id={`${id}source`} name="source" required defaultValue={record?.source ?? ""}>
            {!record && <option value="">Select a source</option>}
            {ENQUIRY_SOURCES.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}
          </select>
        </div>
        <div className="field">
          <label htmlFor={`${id}service`}>Service</label>
          <select id={`${id}service`} name="service" defaultValue={record?.service ?? ""}>
            <option value="">Not selected</option>
            {record?.service && !ENQUIRY_SERVICES.includes(record.service) && <option>{record.service}</option>}
            {ENQUIRY_SERVICES.map((s) => <option key={s}>{s}</option>)}
          </select>
        </div>
        <div className="field wide">
          <label htmlFor={`${id}message`}>Message (optional)</label>
          <textarea id={`${id}message`} name="message" maxLength={2000} rows={4} defaultValue={record?.message ?? ""}></textarea>
        </div>
      </div>
      <hr />
      <h3>Follow-up</h3>
      <p className="adm-form-hint">Your own progress and notes. The customer does not see these.</p>
      <div className="adm-fields">
        <div className="field wide">
          <label htmlFor={`${id}status`}>Status</label>
          <select id={`${id}status`} name="status" defaultValue={record?.status ?? "new"}>
            {ENQUIRY_STATUSES.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}
          </select>
        </div>
        <div className="field wide">
          <label htmlFor={`${id}notes`}>Notes (optional)</label>
          <textarea id={`${id}notes`} name="notes" maxLength={4000} rows={4} defaultValue={record?.notes} placeholder="e.g. Called on 24 Nov, sending quote for 4 ABC 6 kg. Call back Friday."></textarea>
        </div>
      </div>
    </>
  );
}
