"use client";

import { useEffect, useRef, useState } from "react";
import { ENQUIRY_STATUSES, statusInfo } from "@/lib/enquiry-status";
import { Icon } from "./AdminShell";

// Won and lost are the two ways to finish, so they share one last step.
const CLOSED = "closed";
const isClosed = (status: string) => status === "won" || status === "lost";
const OPEN_STEPS = ENQUIRY_STATUSES.filter((s) => !isClosed(s.value));
const CLOSED_CHOICES = ENQUIRY_STATUSES.filter((s) => isClosed(s.value));
const STEPS = [...OPEN_STEPS.map(({ value, label }) => ({ value: value as string, label })), { value: CLOSED, label: "Closed" }];

// Progress bar of an enquiry. Pressing a step only selects it; the button on
// the right saves. Closing asks whether the enquiry was won or lost.
export default function StatusPath({
  status,
  pending,
  error,
  onChange,
}: {
  status: string;
  pending: boolean;
  error: string;
  onChange: (status: string) => Promise<boolean>; // true once saved
}) {
  const [selected, setSelected] = useState("");
  const [closing, setClosing] = useState(false);
  const [tried, setTried] = useState(false); // a save from the pop-up has been tried
  const dialog = useRef<HTMLDialogElement>(null);

  const now = statusInfo(status);
  const closed = isClosed(now.value);
  const current = closed ? CLOSED : now.value;
  const at = STEPS.findIndex((s) => s.value === current);
  const picked = selected === current ? "" : selected;

  // Next.js keeps a page's state after leaving it; come back with nothing selected.
  useEffect(() => {
    const popup = dialog.current;
    return () => {
      setSelected("");
      popup?.close();
    };
  }, []);

  function look(value: string, i: number) {
    if (value === picked) return "on";
    if (value === current) return closed ? now.value : picked ? "outline" : "on";
    return i < at && now.value !== "lost" ? "done" : "";
  }

  function openPopup() {
    setTried(false);
    setClosing(true);
    dialog.current?.showModal();
  }

  function onButton() {
    const target = picked || (closed ? CLOSED : STEPS[at + 1].value);
    if (target === CLOSED) return openPopup();
    setSelected("");
    onChange(target);
  }

  async function onClose(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const choice = String(new FormData(e.currentTarget).get("closed"));
    setTried(true);
    if (choice === now.value || (await onChange(choice))) {
      setSelected("");
      dialog.current?.close();
    }
  }

  return (
    <section className="adm-card adm-path" aria-label="Enquiry status">
      <ol>
        {STEPS.map((s, i) => {
          const style = look(s.value, i);
          const label = closed && s.value === CLOSED ? `Closed ${now.label}` : s.label;
          return (
            <li key={s.value}>
              <button
                type="button"
                className={style}
                aria-current={s.value === current ? "step" : undefined}
                aria-pressed={s.value === picked}
                aria-label={style === "done" ? `${label}, done` : label}
                title={label}
                disabled={pending}
                onClick={() => setSelected(s.value === picked ? "" : s.value)}
              >
                {style === "done" ? "✓" : label}
              </button>
            </li>
          );
        })}
      </ol>
      <button type="button" className="btn btn-primary" disabled={pending} onClick={onButton}>
        {picked === CLOSED
          ? "Select Closed Status"
          : picked
            ? "Mark as Current Status"
            : closed
              ? "Change Closed Status"
              : "✓ Mark Status as Complete"}
      </button>

      <dialog ref={dialog} className="adm-dialog" aria-labelledby="close_title" onClose={() => setClosing(false)}>
        {closing && (
          <form onSubmit={onClose}>
            <div className="adm-dialog-head">
              <h2 id="close_title">Close this enquiry</h2>
              <button type="button" className="adm-x" aria-label="Close" onClick={() => dialog.current?.close()}><Icon name="close" /></button>
            </div>
            {tried && !pending && error && <p className="note err" role="alert">{error}</p>}
            <div className="field">
              <label htmlFor="closed_status">Status *</label>
              <select id="closed_status" name="closed" required defaultValue={closed ? now.value : ""} autoFocus>
                <option value="" disabled>Select a closed status…</option>
                {CLOSED_CHOICES.map((s) => <option key={s.value} value={s.value}>Closed {s.label}</option>)}
              </select>
            </div>
            <div className="adm-dialog-btns">
              <button type="button" className="btn btn-plain" disabled={pending} onClick={() => dialog.current?.close()}>Cancel</button>
              <button type="submit" className="btn btn-primary" disabled={pending}>{pending ? "Saving…" : "Save"}</button>
            </div>
          </form>
        )}
      </dialog>
    </section>
  );
}
