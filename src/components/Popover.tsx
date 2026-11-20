import { AnimatePresence, motion } from "motion/react";
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from "react";
import { createPortal } from "react-dom";

interface Props {
  open: boolean;
  onClose: () => void;
  anchor: RefObject<HTMLElement | null>;
  children: ReactNode;
  align?: "start" | "end";
  width?: number;
  /** statt am Element an dieser Stelle öffnen (Rechtsklick) */
  point?: { x: number; y: number } | null;
}

/** Schwebendes Panel, verankert an einem Element. Schließt bei Klick außerhalb und Esc. */
export function Popover({ open, onClose, anchor, children, align = "end", width = 232, point = null }: Props) {
  const panel = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ top: number; left: number; up: boolean } | null>(null);

  useLayoutEffect(() => {
    if (!open || (!point && !anchor.current)) return;
    const place = () => {
      const r = point ? new DOMRect(point.x, point.y, 0, 0) : anchor.current!.getBoundingClientRect();
      const h = panel.current?.offsetHeight ?? 260;
      const up = r.bottom + h + 12 > window.innerHeight && r.top - h - 12 > 0;
      let left = point ? r.left : align === "end" ? r.right - width : r.left;
      left = Math.max(8, Math.min(left, window.innerWidth - width - 8));
      // nie über den Fensterrand hinaus (z. B. Rechtsklick weit unten, kleines Fenster)
      const top = Math.max(8, Math.min(up ? r.top - h - 6 : r.bottom + 6, window.innerHeight - h - 8));
      setPos({ top, left, up });
    };
    place();
    const id = requestAnimationFrame(place); // nach dem ersten Rendern mit echter Höhe
    window.addEventListener("resize", place);
    return () => {
      cancelAnimationFrame(id);
      window.removeEventListener("resize", place);
    };
  }, [open, anchor, align, width, children, point]);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      const t = e.target as Node;
      if (panel.current?.contains(t) || anchor.current?.contains(t)) return;
      onClose();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        onClose();
      }
    };
    document.addEventListener("pointerdown", onDown, true);
    document.addEventListener("keydown", onKey, true);
    return () => {
      document.removeEventListener("pointerdown", onDown, true);
      document.removeEventListener("keydown", onKey, true);
    };
  }, [open, onClose, anchor]);

  return createPortal(
    <AnimatePresence>
      {open && (
        <motion.div
          ref={panel}
          role="dialog"
          initial={{ opacity: 0, scale: 0.97, y: pos?.up ? 4 : -4 }}
          animate={{ opacity: 1, scale: 1, y: 0 }}
          exit={{ opacity: 0, scale: 0.97, transition: { duration: 0.1 } }}
          transition={{ duration: 0.14, ease: "easeOut" }}
          onPointerDown={(e) => e.stopPropagation()}
          onClick={(e) => e.stopPropagation()}
          className="fixed z-50 max-h-[calc(100vh-16px)] overflow-y-auto rounded-xl border border-line-strong bg-surface p-1.5 shadow-pop"
          style={{
            top: pos?.top ?? -9999,
            left: pos?.left ?? -9999,
            width,
            transformOrigin: align === "end" && !point ? "top right" : "top left",
          }}
        >
          {children}
        </motion.div>
      )}
    </AnimatePresence>,
    document.body,
  );
}

interface ItemProps {
  icon?: ReactNode;
  children: ReactNode;
  onClick: () => void;
  danger?: boolean;
  hint?: string;
  trailing?: ReactNode;
  disabled?: boolean;
}

export function MenuItem({ icon, children, onClick, danger, hint, trailing, disabled }: ItemProps) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className={`flex w-full items-center gap-2.5 rounded-lg px-2.5 py-[7px] text-left text-[13px] transition-colors hover:bg-surface-2 disabled:pointer-events-none disabled:opacity-40 ${
        danger ? "text-danger" : "text-ink"
      }`}
    >
      {icon && <span className={`grid w-4 place-items-center ${danger ? "" : "text-ink-2"}`}>{icon}</span>}
      <span className="flex-1 truncate">{children}</span>
      {hint && <span className="text-xs text-ink-3 tabular">{hint}</span>}
      {trailing}
    </button>
  );
}

export function MenuSeparator() {
  return <div className="mx-2 my-1 h-px bg-line" />;
}

export function MenuLabel({ children }: { children: ReactNode }) {
  return <div className="px-2.5 pb-1 pt-1.5 text-[11px] font-medium uppercase tracking-wide text-ink-3">{children}</div>;
}
