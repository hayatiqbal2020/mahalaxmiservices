import { useEffect, useRef, useState, useSyncExternalStore } from "react";

export type WhatsappLinks = { known: string; anyone: string }; // to the customer's number, or to a contact chosen in WhatsApp
type Options = {
  label: string; word: "Quotation" | "Invoice" | "Receipt" | "Credit note"; pdf: string; // the address of the PDF
  customer: string; phone: string; // empty when WhatsApp cannot use the number
  link: string;
  setNote: (note: { ok: boolean; text: string }) => void;
  onShared?: () => void;
};

// Phones that can send a PDF file straight to another app.
const canSharePdf = () =>
  matchMedia("(pointer: coarse)").matches &&
  Boolean(navigator.canShare?.({ files: [new File([""], "a.pdf", { type: "application/pdf" })] }));

// Sharing a saved quotation or invoice: WhatsApp, the PDF file and the link.
export function useShare({ label, word, pdf, customer, phone, link, setNote, onShared }: Options) {
  const box = useRef<HTMLDialogElement>(null);
  const file = useRef<File | null>(null);
  const [links, setLinks] = useState<WhatsappLinks | null>(null);
  const filesOk = useSyncExternalStore(() => () => {}, canSharePdf, () => false);

  // Next.js keeps a page's state after leaving it; come back to a clean page.
  useEffect(() => {
    const open = box.current;
    return () => open?.close();
  }, []);

  function whatsapp(to: WhatsappLinks) {
    setNote({ ok: true, text: "" });
    setLinks(to);
    box.current?.showModal();
  }
  const opened = () => {
    box.current?.close();
    onShared?.();
  };

  async function sharePdf() {
    try {
      if (!file.current) {
        const response = await fetch(pdf);
        if (!response.ok) throw new Error();
        file.current = new File([await response.blob()], `${label.replace(/[^A-Za-z0-9]+/g, "-")}.pdf`, { type: "application/pdf" });
      }
      await navigator.share({ files: [file.current], title: `${word} ${label}` });
      onShared?.();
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

  // The private link, with its on/off switch.
  const linkBox = (enabled: boolean, pending: boolean, toggle: () => void) => (
    <div className="q-link">
      <div>
        <strong>Customer link</strong>
        <p>{enabled ? <a href={`/${link.split("/").slice(3).join("/")}`} target="_blank" rel="noopener noreferrer">{link}</a> : `Off. Nobody can open this ${word.toLowerCase()} without logging in.`}</p>
      </div>
      <div className="adm-actions">
        {enabled && <button type="button" className="btn btn-plain" onClick={copyLink}>Copy</button>}
        <button type="button" className="btn btn-plain" disabled={pending} onClick={toggle}>{enabled ? "Turn off" : "Turn on"}</button>
      </div>
    </div>
  );

  const dialog = (
    <dialog ref={box} className="adm-dialog adm-touch" aria-labelledby="qs_title" aria-describedby="qs_text">
      <div className="adm-confirm">
        <h2 id="qs_title">Who do you want to send it to?</h2>
        <p id="qs_text">WhatsApp opens with the message ready. Nothing is sent until you press send there.</p>
        <div className="q-send">
          {phone && <a href={links?.known} target="_blank" rel="noopener noreferrer" className="btn btn-primary" onClick={opened}>{customer} ({phone})</a>}
          <a href={links?.anyone} target="_blank" rel="noopener noreferrer" className={`btn ${phone ? "btn-plain" : "btn-primary"}`} onClick={opened}>Choose another contact</a>
          <button type="button" className="btn btn-plain" onClick={() => box.current?.close()}>Cancel</button>
        </div>
      </div>
    </dialog>
  );
  return { whatsapp, sharePdf: filesOk ? sharePdf : null, linkBox, dialog };
}
