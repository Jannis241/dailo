import { AnimatePresence, motion } from "motion/react";
import { X } from "lucide-react";
import { useStore } from "../lib/store";

export function ToastHost() {
  const toasts = useStore((s) => s.toasts);
  const dismiss = useStore((s) => s.dismissToast);
  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-5 z-[70] flex flex-col items-center gap-2 px-4" aria-live="polite">
      <AnimatePresence initial={false}>
        {toasts.map((t) => (
          <motion.div
            key={t.id}
            layout
            initial={{ opacity: 0, y: 12, scale: 0.97 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 6, scale: 0.98, transition: { duration: 0.12 } }}
            transition={{ duration: 0.2, ease: "easeOut" }}
            className={`pointer-events-auto flex max-w-[min(520px,100%)] items-center gap-3 rounded-xl py-2 pl-4 pr-2 text-[13px] shadow-pop ${
              t.tone === "error" ? "bg-danger text-white" : "bg-[#1f1e23] text-white dark:bg-[#ececf0] dark:text-[#18181c]"
            }`}
          >
            <span className="min-w-0 flex-1">{t.message}</span>
            {t.action && (
              <button
                type="button"
                onClick={() => {
                  t.action!.run();
                  dismiss(t.id);
                }}
                className="rounded-md bg-white/12 px-2.5 py-1 font-semibold hover:bg-white/20 dark:bg-black/[0.07] dark:hover:bg-black/[0.12]"
              >
                {t.action.label}
              </button>
            )}
            <button type="button" aria-label="Schließen" onClick={() => dismiss(t.id)} className="grid size-6 place-items-center rounded-md opacity-60 hover:opacity-100">
              <X size={14} />
            </button>
          </motion.div>
        ))}
      </AnimatePresence>
    </div>
  );
}
