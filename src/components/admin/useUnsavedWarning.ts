import { useEffect } from "react";

const QUESTION = "You have unsaved changes. Leave without saving?";

// Asks before leaving the page while `dirty` is true: closing or reloading the
// tab, pressing a link, or (where the browser supports it) the Back button.
export function useUnsavedWarning(dirty: boolean) {
  useEffect(() => {
    if (!dirty) return;
    const onUnload = (e: BeforeUnloadEvent) => e.preventDefault();
    const onClick = (e: MouseEvent) => {
      const link = e.target instanceof Element ? e.target.closest("a") : null;
      if (!link?.href || link.target === "_blank" || e.button || e.metaKey || e.ctrlKey || e.shiftKey) return;
      if (link.origin !== location.origin) return; // onUnload asks
      if (window.confirm(QUESTION)) return;
      e.preventDefault();
      e.stopPropagation();
    };
    const onTraverse = (e: Event & { navigationType?: string }) => {
      if (e.navigationType === "traverse" && e.cancelable && !window.confirm(QUESTION)) e.preventDefault();
    };
    const history = (window as { navigation?: EventTarget }).navigation;
    window.addEventListener("beforeunload", onUnload);
    document.addEventListener("click", onClick, true);
    history?.addEventListener("navigate", onTraverse);
    return () => {
      window.removeEventListener("beforeunload", onUnload);
      document.removeEventListener("click", onClick, true);
      history?.removeEventListener("navigate", onTraverse);
    };
  }, [dirty]);
}
