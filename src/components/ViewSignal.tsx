"use client";

import { useEffect } from "react";

const DELAY_MS = 2000;

// Tells the server that the quotation was really looked at: on screen for two
// seconds. Link previews in chat apps never get this far.
export default function ViewSignal({ token }: { token: string }) {
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const stop = () => {
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", watch);
    };
    const watch = () => {
      clearTimeout(timer);
      if (document.visibilityState !== "visible") return;
      timer = setTimeout(() => {
        stop();
        fetch(`/q/${token}/seen`, { method: "POST", keepalive: true }).catch(() => {});
      }, DELAY_MS);
    };
    document.addEventListener("visibilitychange", watch);
    watch();
    return stop;
  }, [token]);
  return null;
}
