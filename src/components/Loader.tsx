"use client";

import { useEffect, useState } from "react";
import LogoMark from "@/components/LogoMark";

// Full-screen loader shown until the page is interactive.
export default function Loader() {
  const [hidden, setHidden] = useState(false);

  useEffect(() => {
    const hide = () => setHidden(true);
    if (document.readyState === "complete") {
      hide();
      return;
    }
    window.addEventListener("load", hide, { once: true });
    return () => window.removeEventListener("load", hide);
  }, []);

  return (
    <div className={`loader${hidden ? " hide" : ""}`} aria-hidden={hidden}>
      <div className="loader-inner">
        <div className="loader-ring">
          <div className="logo-icon">
            <LogoMark size={36} />
          </div>
        </div>
        <div>
          <strong>
            MAHALAXMI <em>SERVICES</em>
          </strong>
        </div>
        <small>Fire Safety Solutions</small>
      </div>
    </div>
  );
}
