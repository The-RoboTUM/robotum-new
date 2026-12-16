// Small helpers shared by the membership certificate components.
import clsx from "clsx";
import { CERTIFICATE_STATUS } from "@data";

// Average hours per week accepted by the forms (the DB allows up to 60).
export const MIN_HOURS = 1;
export const MAX_HOURS = 40;
// Role / title on the certificate (the DB allows up to 120).
export const MAX_ROLE = 120;

const STATUS = {
  [CERTIFICATE_STATUS.PENDING]: {
    label: "Pending",
    tone: "border-amber-400/40 bg-amber-500/10 text-amber-200",
  },
  [CERTIFICATE_STATUS.SIGNED]: {
    label: "Signed",
    tone: "border-emerald-400/40 bg-emerald-500/10 text-emerald-200",
  },
  [CERTIFICATE_STATUS.DECLINED]: {
    label: "Declined",
    tone: "border-red-400/40 bg-red-500/10 text-red-200",
  },
  [CERTIFICATE_STATUS.WITHDRAWN]: {
    label: "Withdrawn",
    tone: "border-white/15 bg-white/5 text-white/60",
  },
};

export function StatusBadge({ status }) {
  const s = STATUS[status];
  return (
    <span
      className={clsx(
        "inline-flex items-center whitespace-nowrap rounded-full border px-2 py-0.5 text-[11px] font-medium",
        s?.tone ?? "border-white/15 bg-white/5 text-white/70",
      )}
    >
      {s?.label ?? status}
    </span>
  );
}

/** ISO timestamp or "YYYY-MM-DD" -> "8 Sept 2026". */
export const formatShortDate = (value) => {
  if (!value) return "";
  const date = /^\d{4}-\d{2}-\d{2}$/.test(value)
    ? new Date(`${value}T12:00:00`)
    : new Date(value);
  return date.toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
};

/** A readable message from a Supabase/RPC error. */
export const errorText = (err, fallback) =>
  err?.message && !/^(TypeError|FetchError)/.test(err.message)
    ? err.message
    : fallback;
