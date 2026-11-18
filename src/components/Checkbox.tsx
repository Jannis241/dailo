import { motion } from "motion/react";

interface Props {
  checked: boolean;
  onChange: (checked: boolean) => void;
  size?: "md" | "sm";
  label: string;
  disabled?: boolean;
}

/** Runder Haken mit kurzer, dezenter Animation. */
export function Checkbox({ checked, onChange, size = "md", label, disabled }: Props) {
  const px = size === "md" ? 20 : 16;
  return (
    <button
      type="button"
      role="checkbox"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={(e) => {
        e.stopPropagation();
        onChange(!checked);
      }}
      onPointerDown={(e) => e.stopPropagation()}
      className="group/check relative grid shrink-0 place-items-center rounded-full outline-offset-2"
      style={{ width: px, height: px }}
    >
      <motion.span
        className="absolute inset-0 rounded-full border-[1.5px]"
        initial={false}
        animate={{
          backgroundColor: checked ? "var(--accent)" : "rgba(0,0,0,0)",
          borderColor: checked ? "var(--accent)" : "var(--text-3)",
          scale: checked ? [1, 0.86, 1] : 1,
        }}
        transition={{ duration: 0.22, ease: "easeOut" }}
      />
      {!checked && !disabled && (
        <span className="absolute inset-[3px] rounded-full bg-accent opacity-0 transition-opacity duration-150 group-hover/check:opacity-15" />
      )}
      <svg viewBox="0 0 20 20" className="relative" width={px} height={px} fill="none">
        <motion.path
          d="M6 10.4l2.7 2.6L14.2 7.4"
          stroke="white"
          strokeWidth={2}
          strokeLinecap="round"
          strokeLinejoin="round"
          initial={false}
          animate={{ pathLength: checked ? 1 : 0, opacity: checked ? 1 : 0 }}
          transition={{ duration: 0.22, ease: "easeOut", delay: checked ? 0.05 : 0 }}
        />
      </svg>
    </button>
  );
}
