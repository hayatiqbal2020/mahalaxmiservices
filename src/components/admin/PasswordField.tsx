"use client";

import { useState, type ComponentProps } from "react";
import { Icon } from "@/components/admin/AdminShell";

// Password box with an eye button to show or hide what was typed.
export default function PasswordField({
  id,
  label,
  ...input
}: { id: string; label: string } & Omit<ComponentProps<"input">, "id" | "type">) {
  const [show, setShow] = useState(false);
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      <div className="adm-pass">
        <input {...input} id={id} type={show ? "text" : "password"} required />
        <button type="button" aria-label={show ? "Hide password" : "Show password"} onClick={() => setShow((s) => !s)}>
          <Icon name={show ? "eyeOff" : "eye"} />
        </button>
      </div>
    </div>
  );
}
