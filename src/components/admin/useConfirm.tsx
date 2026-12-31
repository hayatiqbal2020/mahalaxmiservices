import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useTransition } from "react";

type Result = { ok: boolean; message: string; id?: number; code?: string };
export type Ask = {
  title: string; text: React.ReactNode; button: string; danger?: boolean;
  field?: { label: string; type: "text" | "date"; value: string; min?: string; max?: string; needed?: string }; // one box to fill in; `needed` is said when it is empty
  run: (value: string) => Promise<Result>; // gets what was filled in
  to?: (id?: number) => string; // the page to open afterwards
  then?: (result: Result) => Ask | undefined; // another question, depending on the result
};

// The buttons of a saved quotation or invoice: runs one action at a time, asks
// first where needed, and keeps the message to show above the buttons.
export function useConfirm() {
  const router = useRouter();
  const box = useRef<HTMLDialogElement>(null);
  const [ask, setAsk] = useState<Ask | null>(null);
  const [value, setValue] = useState("");
  const [error, setError] = useState(""); // beside the box
  const [note, setNote] = useState({ ok: true, text: "" });
  const [pending, startTransition] = useTransition();
  const busy = useRef(false);

  // Next.js keeps a page's state after leaving it; come back to a clean page.
  useEffect(() => {
    const open = box.current;
    return () => {
      open?.close();
      setNote({ ok: true, text: "" });
    };
  }, []);

  function run(work: Ask["run"], to?: Ask["to"], then?: Ask["then"], field?: Ask["field"]) {
    if (busy.current) return;
    busy.current = true;
    startTransition(async () => {
      const result: Result = await work(value.trim()).catch(() => ({ ok: false, message: "Something went wrong. Please try again." }));
      busy.current = false;
      const next = then?.(result);
      if (next) return setAsk(next); // the box stays open
      if (field && !result.ok) return setError(result.message);
      box.current?.close();
      if (result.ok && to) return router.push(to(result.id));
      setNote({ ok: result.ok, text: result.message });
    });
  }
  function confirm(next: Ask) {
    setNote({ ok: true, text: "" });
    setAsk(next);
    setValue(next.field?.value ?? "");
    setError("");
    box.current?.showModal();
  }

  function answer(e: React.FormEvent) {
    e.preventDefault();
    if (!ask) return;
    if (ask.field?.needed && !value.trim()) return setError(ask.field.needed);
    run(ask.run, ask.to, ask.then, ask.field);
  }

  const field = ask?.field;
  const dialog = (
    <dialog ref={box} className="adm-dialog adm-touch" role="alertdialog" aria-labelledby="qa_title" aria-describedby="qa_text">
      <form className="adm-confirm" onSubmit={answer} noValidate>
        <h2 id="qa_title">{ask?.title}</h2>
        <p id="qa_text">{ask?.text}</p>
        {field && (
          <div className="field">
            <label htmlFor="qa_field">{field.label}</label>
            <input
              id="qa_field" type={field.type} value={value} min={field.min} max={field.max} maxLength={300} autoComplete="off"
              aria-invalid={error ? true : undefined} aria-describedby={error ? "qa_error" : undefined}
              onChange={(e) => { setValue(e.target.value); setError(""); }}
            />
            {error && <p id="qa_error" className="adm-field-err" role="alert">{error}</p>}
          </div>
        )}
        <div className="adm-dialog-btns">
          <button type="button" className="btn btn-plain" disabled={pending} autoFocus onClick={() => box.current?.close()}>Not now</button>
          <button type="submit" className={`btn ${ask?.danger ? "btn-danger" : "btn-primary"}`} disabled={pending}>{pending ? "Please wait…" : ask?.button}</button>
        </div>
      </form>
    </dialog>
  );
  return { note, setNote, pending, run, confirm, dialog };
}
