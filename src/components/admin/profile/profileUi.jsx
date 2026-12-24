// Small building blocks shared by the /admin/profile cards.
import clsx from "clsx";
import { getProfileFileUrl, PROFILE_REQUEST_STATUS } from "@data";

export const LINK_CLASS =
  "rounded text-accent hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent";

export function Card({ id, title, action, children }) {
  return (
    <section aria-labelledby={id} className="card-surface min-w-0 p-6 sm:p-8">
      <div className="mb-4 flex items-center justify-between gap-3">
        <h2 id={id} className="scroll-mt-28 text-lg font-semibold text-white">
          {title}
        </h2>
        {action}
      </div>
      {children}
    </section>
  );
}

export function Muted({ children }) {
  return <p className="text-sm text-white/50">{children}</p>;
}

/** Label + control; pass the control's id as `htmlFor`. */
export function Field({ htmlFor, label, hint, children }) {
  return (
    <div className="space-y-1">
      <label htmlFor={htmlFor} className="text-xs text-white/70">
        {label}
      </label>
      {children}
      {hint && <p className="text-xs text-white/50">{hint}</p>}
    </div>
  );
}

const REQUEST_TONES = {
  [PROFILE_REQUEST_STATUS.PENDING]:
    "border-amber-400/40 bg-amber-500/10 text-amber-200",
  [PROFILE_REQUEST_STATUS.APPROVED]:
    "border-emerald-400/40 bg-emerald-500/10 text-emerald-200",
  [PROFILE_REQUEST_STATUS.DECLINED]:
    "border-red-400/40 bg-red-500/10 text-red-200",
};

export function RequestStatusBadge({ status }) {
  return (
    <span
      className={clsx(
        "inline-flex items-center rounded-full border px-2 py-0.5 text-[11px] font-medium capitalize",
        REQUEST_TONES[status] ?? "border-white/15 bg-white/5 text-white/60",
      )}
    >
      {status}
    </span>
  );
}

/**
 * Open a private PDF in a new tab. The tab is opened before waiting for the link,
 * otherwise browsers block it as a popup.
 */
export async function openProfileFile(bucket, filePath) {
  const tab = window.open("", "_blank");
  if (tab) tab.opener = null;
  try {
    const url = await getProfileFileUrl(bucket, filePath);
    if (tab) tab.location.href = url;
    else window.location.href = url;
  } catch (err) {
    tab?.close();
    throw err;
  }
}
