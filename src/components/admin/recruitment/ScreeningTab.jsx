// src/components/admin/recruitment/ScreeningTab.jsx
// "CV screening" tab of /admin/recruitment (hard-skill reviews for now).
// "Screener mode" shows what a screener sees; "Manage" distributes the CVs.
// The switch only changes the view - the database decides who may do what
// (today: admins only; see migration 0011).
import { useSearchParams } from "react-router-dom";
import ManageView from "./screening/ManageView";
import ScreenerView from "./screening/ScreenerView";
import { ToggleChip } from "./screening/screeningUi";

const MODES = [
  { id: "screener", label: "Screener mode" },
  { id: "manage", label: "Manage" },
];

export default function ScreeningTab() {
  const [searchParams, setSearchParams] = useSearchParams();
  const mode = MODES.some((m) => m.id === searchParams.get("mode"))
    ? searchParams.get("mode")
    : MODES[0].id;

  const setMode = (id) =>
    setSearchParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        next.set("mode", id);
        return next;
      },
      { replace: true },
    );

  return (
    <div className="flex flex-col gap-5">
      <div role="group" aria-label="Screening view" className="flex flex-wrap gap-2">
        {MODES.map((m) => (
          <ToggleChip key={m.id} active={mode === m.id} onClick={() => setMode(m.id)}>
            {m.label}
          </ToggleChip>
        ))}
      </div>
      {mode === "manage" ? <ManageView /> : <ScreenerView />}
    </div>
  );
}
