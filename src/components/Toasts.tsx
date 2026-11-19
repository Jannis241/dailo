import { AnimatePresence, motion } from "motion/react";
import { X } from "lucide-react";
import { useStore } from "../lib/store";

export function ToastHost() {
  const toasts = useStore((s) => s.toasts);
  const dismiss = useStore((s) => s.dismissToast);
  const hold = useStore((s) => s.holdToast);
  // über der Leiste der Mehrfachauswahl
  const lifted = useStore((s) => s.selectionAnchor !== null);
  return (
    <div
      className={`pointer-events-none fixed inset-x-0 z-[70] flex flex-col items-center gap-2 px-4 transition-[bottom] duration-200 ${lifted ? "bottom-[68px]" : "bottom-5"}`}
      aria-live="polite"
    >
      <AnimatePresence initial={false}>
        {toasts.map((t) => (
          <motion.div
            key={t.id}
            layout
            role={t.choices ? "group" : undefined}
            aria-label={t.choices ? t.message : undefined}
            initial={{ opacity: 0, y: 12, scale: 0.97 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 6, scale: 0.98, transition: { duration: 0.12 } }}
            transition={{ duration: 0.2, ease: "easeOut" }}
            onMouseEnter={() => hold(t.id, true)}
            onMouseLeave={() => hold(t.id, false)}
            onFocus={() => hold(t.id, true)}
            className={`pointer-events-auto max-w-[min(560px,100%)] rounded-xl py-2 pl-4 pr-2 text-[13px] shadow-pop ${
              t.tone === "error"
                ? "bg-danger text-white"
                : "bg-[#1f1e23] text-white dark:bg-[#2c2c33] dark:text-[#ececf0] dark:shadow-[0_0_0_1px_rgb(255_255_255/0.09),0_16px_40px_-8px_rgb(0_0_0/0.7)]"
            }`}
          >
            <div className="flex items-center gap-3">
              <span className="min-w-0 flex-1">{t.message}</span>
              {t.action && (
                <button
                  type="button"
                  onClick={() => {
                    t.action!.run();
                    dismiss(t.id);
                  }}
                  className="rounded-md bg-white/12 px-2.5 py-1 font-semibold hover:bg-white/20 dark:bg-white/[0.08] dark:hover:bg-white/[0.14]"
                >
                  {t.action.label}
                </button>
              )}
              <button type="button" aria-label="Schließen" onClick={() => dismiss(t.id)} className="grid size-6 place-items-center rounded-md opacity-60 hover:opacity-100">
                <X size={14} />
              </button>
            </div>
            {t.choices && (
              <div className="mb-0.5 mt-1.5 flex flex-wrap items-center gap-1.5 pr-2" role="group" aria-label={t.choices.prompt}>
                <span className="mr-0.5 text-[12px] opacity-60">{t.choices.prompt}:</span>
                {t.choices.options.map((o) => (
                  <button
                    key={o.label}
                    type="button"
                    onClick={() => {
                      o.run();
                      dismiss(t.id);
                    }}
                    className="rounded-full border border-white/20 px-2.5 py-0.5 text-[12px] font-medium hover:bg-white/12 dark:border-white/[0.14] dark:hover:bg-white/[0.08]"
                  >
                    {o.label}
                  </button>
                ))}
              </div>
            )}
          </motion.div>
        ))}
      </AnimatePresence>
    </div>
  );
}
