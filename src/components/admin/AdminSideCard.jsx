// src/components/admin/AdminSideCard.jsx
// Sticky editor panel that sits beside an admin list.
// Without write access to the current admin area its contents are shown
// read-only: a disabled <fieldset> disables every input and button inside.
// Pass lockWhenReadOnly={false} when the card also holds controls that are
// needed just to view (e.g. a member picker) and lock the editing parts yourself.
// Pass onClose to show a close (×) button in the header; it stays usable
// read-only, since it sits outside the disabled fieldset.
import { XMarkIcon } from "@heroicons/react/24/outline";
import { useAdminAccess } from "@hooks/useAdminAccess";

export default function AdminSideCard({
  title,
  description,
  lockWhenReadOnly = true,
  onClose,
  children,
}) {
  const { canWrite } = useAdminAccess();

  return (
    <div className="card-surface p-5 sm:p-6 xl:sticky xl:top-6">
      {(title || description || onClose) && (
        <div className="mb-4 pb-4 border-b border-white/10 flex items-start gap-3">
          <div className="min-w-0 flex-1 space-y-1">
            {title && (
              <h2 className="text-sm font-semibold text-white">{title}</h2>
            )}
            {description && (
              <p className="text-xs text-white/60 leading-relaxed">
                {description}
              </p>
            )}
          </div>
          {onClose && (
            <button
              type="button"
              onClick={onClose}
              aria-label="Close"
              className="-mr-1 -mt-1 shrink-0 cursor-pointer rounded-md p-1 text-white/60 transition-colors hover:bg-white/10 hover:text-white focus:outline-none focus-visible:ring-2 focus-visible:ring-accent/60"
            >
              <XMarkIcon className="h-5 w-5" aria-hidden />
            </button>
          )}
        </div>
      )}
      {!canWrite && (
        <p className="chip mb-4">Read-only - you can view but not change this.</p>
      )}
      {lockWhenReadOnly ? (
        <fieldset disabled={!canWrite} className="min-w-0 disabled:opacity-70">
          {children}
        </fieldset>
      ) : (
        children
      )}
    </div>
  );
}
