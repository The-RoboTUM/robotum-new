// Request list with filters: type, project, and (for Board / admins, who see
// everything) whether a project lead or only the Board decides.
import { useId, useState } from "react";
import { Field } from "@components/admin/profile/profileUi";
import { requestTypeLabel } from "@config/requestTypes";
import RequestList from "./RequestList";

const ALL = "";
const byLabel = (a, b) => a.label.localeCompare(b.label);

/** Unique { value, label } pairs that occur in the list. */
function optionsFrom(requests, value, label) {
  const found = new Map();
  for (const r of requests) if (value(r)) found.set(value(r), label(r));
  return [...found].map(([v, l]) => ({ value: v, label: l })).sort(byLabel);
}

export default function FilteredRequests({
  requests,
  seesAll,
  emptyText,
  onSaved,
  onError,
}) {
  const id = useId();
  const [type, setType] = useState(ALL);
  const [project, setProject] = useState(ALL);
  const [decider, setDecider] = useState(ALL);

  const filters = [
    {
      key: "type",
      label: "Type",
      value: type,
      onChange: setType,
      options: optionsFrom(requests, (r) => r.field, (r) => requestTypeLabel(r.field)),
    },
    {
      key: "project",
      label: "Project",
      value: project,
      onChange: setProject,
      options: optionsFrom(requests, (r) => r.projectId, (r) => r.projectName),
    },
    ...(seesAll
      ? [
          {
            key: "decider",
            label: "Goes to",
            value: decider,
            onChange: setDecider,
            options: [
              { value: "lead", label: "Project leads" },
              { value: "board", label: "Board only" },
            ],
          },
        ]
      : []),
  ];

  const visible = requests.filter(
    (r) =>
      (!type || r.field === type) &&
      (!project || r.projectId === project) &&
      (!decider || (decider === "lead") === Boolean(r.leadName)),
  );

  return (
    <div className="space-y-5">
      {requests.length > 0 && (
        <div className="grid gap-3 sm:grid-cols-3">
          {filters.map((f) => (
            <Field key={f.key} htmlFor={`${id}-${f.key}`} label={f.label}>
              <select
                id={`${id}-${f.key}`}
                value={f.value}
                onChange={(e) => f.onChange(e.target.value)}
                className="field-input"
              >
                <option value={ALL}>All</option>
                {/* Keep a chosen value listed after its last request is gone. */}
                {f.value && !f.options.some((o) => o.value === f.value) && (
                  <option value={f.value}>Current filter</option>
                )}
                {f.options.map((o) => (
                  <option key={o.value} value={o.value}>
                    {o.label}
                  </option>
                ))}
              </select>
            </Field>
          ))}
        </div>
      )}
      <RequestList
        requests={visible}
        onSaved={onSaved}
        onError={onError}
        emptyText={requests.length > 0 ? "No requests match these filters." : emptyText}
      />
    </div>
  );
}
