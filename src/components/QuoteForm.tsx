"use client";

import { useRef, useState } from "react";
import { saveEnquiry } from "@/app/actions/enquiry";
import { ENQUIRY_SERVICES } from "@/lib/enquiry-status";
import { site } from "@/lib/site";

export default function QuoteForm({ service = "" }: { service?: string }) {
  const [status, setStatus] = useState<"idle" | "sending" | "saved" | "failed">("idle");
  const [whatsapp, setWhatsapp] = useState("");
  const dialog = useRef<HTMLDialogElement>(null);

  // Enquiry form -> saved to the database, then the customer is offered WhatsApp
  function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const raw = (id: string) =>
      (
        form.querySelector<HTMLInputElement>(`#${id}`)?.value ?? ""
      ).trim();
    const v = (id: string) => encodeURIComponent(raw(id));
    const text = `Hello Mahalaxmi Services,%0A%0AName: ${v("name")}%0APhone: ${v("phone")}%0AEmail: ${v("email")}%0AService: ${v("service")}%0AMessage: ${v("msg")}`;
    setWhatsapp(`${site.whatsappBase}?text=${text}`);
    setStatus("sending");
    // The form is cleared only once the enquiry is really saved.
    saveEnquiry({
      name: raw("name"),
      phone: raw("phone"),
      email: raw("email"),
      service: raw("service"),
      message: raw("msg"),
      website: raw("website"),
    }).then(
      ({ ok }) => {
        setStatus(ok ? "saved" : "failed");
        if (!ok) return;
        form.reset();
        dialog.current?.showModal();
      },
      () => setStatus("failed"),
    );
  }

  return (
    <>
      <form id="quoteForm" className="reveal" onSubmit={onSubmit}>
        <h3>Request a Free Quote</h3>
        <div className="form-row">
          <div className="field"><label htmlFor="name">Full Name *</label><input id="name" type="text" placeholder="Your name" required /></div>
          <div className="field"><label htmlFor="phone">Phone Number *</label><input id="phone" type="tel" placeholder="+91" required pattern="[0-9+ ]{10,15}" /></div>
        </div>
        <div className="form-row">
          <div className="field"><label htmlFor="email">Email</label><input id="email" type="email" placeholder="you@example.com" /></div>
          <div className="field"><label htmlFor="service">Service Required *</label>
            <select id="service" defaultValue={service} required>
              <option value="">Select a service</option>
              {ENQUIRY_SERVICES.map((s) => <option key={s}>{s}</option>)}
            </select>
          </div>
        </div>
        <div className="field"><label htmlFor="msg">Message</label><textarea id="msg" placeholder="Tell us about your requirement (type of premises, quantity, etc.)"></textarea></div>
        <input id="website" type="text" tabIndex={-1} autoComplete="off" aria-hidden="true" style={{ position: "absolute", left: "-9999px", width: "1px", height: "1px", opacity: 0 }} />
        <button type="submit" className="btn btn-primary" disabled={status === "sending"}>{status === "sending" ? "Sending…" : "Send Enquiry →"}</button>
        <p className="form-alt">Prefer to talk? Call <a href={site.telHref}>{site.phone}</a> or <a href={site.mailHref}>email us</a>.</p>
        <div role="status">
          {status === "saved" && <div className="form-msg" style={{ display: "block" }}>Enquiry sent. We&apos;ll get back to you shortly!</div>}
          {status === "failed" && <div className="form-msg err" style={{ display: "block" }}>Sorry, your enquiry could not be sent from this form. Please <a href={whatsapp} target="_blank" rel="noopener">send it on WhatsApp</a> or call <a href={site.telHref}>{site.phone}</a>.</div>}
        </div>
      </form>
      <dialog ref={dialog} className="wa-dialog" aria-labelledby="wa_title" aria-describedby="wa_text">
        <h3 id="wa_title">Enquiry sent. Want a quicker reply?</h3>
        <p id="wa_text">We have your details and will contact you shortly. For a quick response, you can also send them to us on WhatsApp.</p>
        <a href={whatsapp} target="_blank" rel="noopener" className="btn btn-whatsapp" onClick={() => dialog.current?.close()}>Send on WhatsApp</a>
        <button type="button" className="btn btn-quiet" onClick={() => dialog.current?.close()}>No, thanks</button>
      </dialog>
    </>
  );
}
