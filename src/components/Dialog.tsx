import { AnimatePresence, motion } from "motion/react";
import { useEffect, useRef, type ReactNode } from "react";
import { create } from "zustand";

interface ConfirmOptions {
  title: string;
  message: ReactNode;
  confirmLabel: string;
  danger?: boolean;
}

interface DialogState {
  current: (ConfirmOptions & { resolve: (ok: boolean) => void }) | null;
}

const useDialog = create<DialogState>(() => ({ current: null }));

/** Zeigt eine Sicherheitsabfrage. Nur für folgenreiche Aktionen verwenden. */
export function confirmDialog(opts: ConfirmOptions): Promise<boolean> {
  return new Promise((resolve) => useDialog.setState({ current: { ...opts, resolve } }));
}

export function DialogHost() {
  const current = useDialog((s) => s.current);
  const close = (ok: boolean) => {
    current?.resolve(ok);
    useDialog.setState({ current: null });
  };
  return (
    <Modal open={!!current} onClose={() => close(false)}>
      {current && (
        <>
          <h2 className="text-[15px] font-semibold">{current.title}</h2>
          <div className="mt-2 text-[13px] leading-relaxed text-ink-2">{current.message}</div>
          <div className="mt-6 flex justify-end gap-2">
            <Button onClick={() => close(false)}>Abbrechen</Button>
            <Button variant={current.danger ? "danger" : "primary"} onClick={() => close(true)} autoFocus>
              {current.confirmLabel}
            </Button>
          </div>
        </>
      )}
    </Modal>
  );
}

export function Modal({
  open, onClose, children, wide = false, label,
}: {
  open: boolean;
  onClose: () => void;
  children: ReactNode;
  /** breitere Karte (z. B. „Tag abschließen“) – dann als normaler Dialog statt Sicherheitsabfrage */
  wide?: boolean;
  label?: string;
}) {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        onClose();
      }
    };
    document.addEventListener("keydown", onKey, true);
    return () => document.removeEventListener("keydown", onKey, true);
  }, [open, onClose]);

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          className="fixed inset-0 z-[60] grid place-items-center bg-black/25 p-6 backdrop-blur-[2px] dark:bg-black/50"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.15 }}
          onPointerDown={(e) => {
            if (!box.current?.contains(e.target as Node)) onClose();
          }}
        >
          <motion.div
            ref={box}
            role={wide ? "dialog" : "alertdialog"}
            aria-modal="true"
            aria-label={label}
            className={`w-full rounded-2xl border border-line-strong bg-surface shadow-pop ${
              wide ? "max-h-[calc(100vh-48px)] max-w-[560px] overflow-y-auto p-5" : "max-w-[400px] p-6"
            }`}
            initial={{ opacity: 0, scale: 0.96, y: 6 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.97 }}
            transition={{ duration: 0.18, ease: "easeOut" }}
          >
            {children}
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: "default" | "primary" | "danger" | "ghost";
  small?: boolean;
}

export function Button({ variant = "default", small, className = "", ...rest }: ButtonProps) {
  const styles = {
    default: "bg-surface-2 text-ink hover:bg-surface-3 border border-line",
    primary: "bg-accent text-white hover:bg-accent-hover",
    danger: "bg-danger text-white hover:brightness-110",
    ghost: "text-ink-2 hover:bg-surface-2 hover:text-ink",
  }[variant];
  return (
    <button
      type="button"
      className={`inline-flex items-center justify-center gap-1.5 rounded-lg font-medium transition-[background-color,filter,color] disabled:opacity-50 ${
        small ? "h-7 px-2.5 text-[12px]" : "h-8 px-3.5 text-[13px]"
      } ${styles} ${className}`}
      {...rest}
    />
  );
}
