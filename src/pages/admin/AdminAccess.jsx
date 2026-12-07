// src/pages/admin/AdminAccess.jsx
// Admin-only editor for public.access_grants: who may read or write which
// admin area. Only profiles.is_admin reaches this page (AdminRoute +
// ADMIN_ONLY_PAGES) and RLS on access_grants allows only admins anyway.
import { useCallback, useEffect, useMemo, useState } from "react";
import { logger } from "@utils/logger";
import { formatEnumLabel } from "@utils/formatCategory";
import AdminLayout from "@components/admin/AdminLayout";
import AdminBanner from "@components/admin/AdminBanner";
import AdminListHeader from "@components/admin/AdminListHeader";
import AdminSideCard from "@components/admin/AdminSideCard";
import Button from "@components/ui/Button";
import {
  adminFetchAccessGrants,
  adminUpsertAccessGrant,
  adminDeleteAccessGrant,
  ENUM_TYPES,
  MEMBER_STATUS_DELETED,
} from "@data";
import { useEnumOptions } from "@hooks/useEnumOptions";
import { ADMIN_AREAS } from "@config/adminAreas";

// Areas that "All areas" grants do NOT cover (migration 0013).
const EXCLUDED_FROM_ALL_AREAS = ["recruitment"];

const LEVEL_HINTS = {
  read: "can view",
  write: "can view and edit",
};

const ALL = "__all__"; // filter value: no filter

function emptyForm(defaultLevel) {
  return {
    area: "",
    level: defaultLevel,
    memberId: "",
    membershipType: "",
    departmentSlug: "",
    projectId: "",
    note: "",
  };
}

// Admin page label for an access_area value, else the formatted enum value.
function areaLabel(area) {
  if (!area) return "All areas";
  return (
    ADMIN_AREAS.find((a) => a.area === area)?.label ?? formatEnumLabel(area)
  );
}

export default function AdminAccess() {
  const { options: areaOptions } = useEnumOptions(ENUM_TYPES.ACCESS_AREA);
  const { options: levelOptions } = useEnumOptions(ENUM_TYPES.ACCESS_LEVEL);
  const { options: membershipOptions } = useEnumOptions(
    ENUM_TYPES.MEMBERSHIP_TYPE,
    { includeAll: true },
  );
  const defaultLevel = levelOptions[0]?.value ?? "read";

  const [data, setData] = useState({
    grants: [],
    members: [],
    departments: [],
    projects: [],
  });
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState("");
  const [successMsg, setSuccessMsg] = useState("");
  const [areaFilter, setAreaFilter] = useState(ALL);

  const [editingId, setEditingId] = useState(null); // null = new grant
  const [form, setForm] = useState(() => emptyForm(defaultLevel));

  const load = useCallback(async () => {
    setLoading(true);
    setErrorMsg("");
    try {
      setData(await adminFetchAccessGrants());
    } catch (err) {
      logger.error("Error loading access grants:", err);
      setErrorMsg("Failed to load access grants.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const memberName = useMemo(
    () => new Map(data.members.map((m) => [m.id, m.name])),
    [data.members],
  );
  const departmentName = useMemo(
    () => new Map(data.departments.map((d) => [d.slug, d.name])),
    [data.departments],
  );
  const projectName = useMemo(
    () => new Map(data.projects.map((p) => [p.id, p.name])),
    [data.projects],
  );

  // "Seniors · in Operations dept. · on Project X" - every part must match.
  const describeSubjects = (g) => {
    const parts = [];
    if (g.memberId) parts.push(memberName.get(g.memberId) ?? "Unknown person");
    if (g.membershipType) parts.push(formatEnumLabel(g.membershipType));
    if (g.departmentSlug)
      parts.push(
        `${departmentName.get(g.departmentSlug) ?? g.departmentSlug} department`,
      );
    if (g.projectId)
      parts.push(`project ${projectName.get(g.projectId) ?? "(unknown)"}`);
    return parts;
  };

  const visibleGrants = useMemo(() => {
    const list =
      areaFilter === ALL
        ? data.grants
        : data.grants.filter((g) => (g.area ?? "") === areaFilter);
    // All-areas grants first, then by area, write before read.
    return [...list].sort(
      (a, b) =>
        (a.area ?? "").localeCompare(b.area ?? "") ||
        (b.level ?? "").localeCompare(a.level ?? ""),
    );
  }, [data.grants, areaFilter]);

  // Deleted members can't get access (only active/inactive count), so leave
  // them out of the picker unless the grant being edited already names one.
  const memberChoices = data.members.filter(
    (m) => m.status !== MEMBER_STATUS_DELETED || m.id === form.memberId,
  );

  const startNew = () => {
    setEditingId(null);
    setForm(emptyForm(defaultLevel));
  };

  const startEdit = (g) => {
    setEditingId(g.id);
    setSuccessMsg("");
    setForm({
      area: g.area ?? "",
      level: g.level ?? defaultLevel,
      memberId: g.memberId ?? "",
      membershipType: g.membershipType ?? "",
      departmentSlug: g.departmentSlug ?? "",
      projectId: g.projectId ?? "",
      note: g.note ?? "",
    });
  };

  const handleChange = (e) => {
    const { name, value } = e.target;
    setForm((prev) => ({ ...prev, [name]: value }));
  };

  const hasSubject = Boolean(
    form.memberId || form.membershipType || form.departmentSlug || form.projectId,
  );

  const handleSave = async (e) => {
    e.preventDefault();
    setErrorMsg("");
    setSuccessMsg("");
    setSaving(true);
    try {
      await adminUpsertAccessGrant({ id: editingId, ...form });
      await load();
      startNew();
      setSuccessMsg(editingId ? "Access grant updated." : "Access grant added.");
    } catch (err) {
      logger.error("Error saving access grant:", err);
      setErrorMsg(err.message || "Failed to save access grant.");
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (g) => {
    const who = describeSubjects(g).join(" + ") || "these people";
    if (
      !window.confirm(
        `Remove ${g.level} access to ${areaLabel(g.area)} for ${who}?`,
      )
    )
      return;
    setErrorMsg("");
    setSuccessMsg("");
    try {
      await adminDeleteAccessGrant(g.id);
      if (editingId === g.id) startNew();
      await load();
      setSuccessMsg("Access grant removed.");
    } catch (err) {
      logger.error("Error deleting access grant:", err);
      setErrorMsg("Failed to remove access grant.");
    }
  };

  const formSubjects = describeSubjects(form);
  const excludedNote = EXCLUDED_FROM_ALL_AREAS.map(areaLabel).join(", ");

  return (
    <AdminLayout
      title="Access"
      description="Who may read or edit which admin area. A rule applies to everyone matching all of its selected fields. Full admins (is_admin) always have access to everything and are not listed here."
    >
      <AdminBanner message={errorMsg} />
      <AdminBanner message={successMsg} tone="success" />

      <div className="grid gap-8 md:grid-cols-[2fr_minmax(0,1.5fr)] items-start">
        {/* List */}
        <div>
          <AdminListHeader
            title="Access rules"
            count={loading ? undefined : visibleGrants.length}
            buttonLabel="+ New rule"
            onButtonClick={startNew}
          />

          <div className="mb-4">
            <label className="sr-only" htmlFor="access-area-filter">
              Filter by area
            </label>
            <select
              id="access-area-filter"
              value={areaFilter}
              onChange={(e) => setAreaFilter(e.target.value)}
              className="field-input"
            >
              <option value={ALL}>Every rule</option>
              <option value="">Only “All areas” rules</option>
              {areaOptions.map((o) => (
                <option key={o.value} value={o.value}>
                  Only {areaLabel(o.value)}
                </option>
              ))}
            </select>
          </div>

          {loading ? (
            <p className="text-sm text-white/60">Loading…</p>
          ) : visibleGrants.length === 0 ? (
            <p className="text-sm text-white/60">
              No access rules here yet. Add one on the right.
            </p>
          ) : (
            <ul className="space-y-3">
              {visibleGrants.map((g) => {
                const subjects = describeSubjects(g);
                const active = editingId === g.id;
                return (
                  <li
                    key={g.id}
                    className={`flex items-start justify-between gap-3 card-surface card-surface-hover px-4 py-3 ${
                      active ? "ring-1 ring-accent/60" : ""
                    }`}
                  >
                    <div className="space-y-1.5 min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="chip">{areaLabel(g.area)}</span>
                        <span
                          className={`inline-block text-[11px] px-2 py-0.5 rounded-full border ${
                            g.level === "write"
                              ? "bg-accent/20 border-accent/40 text-white"
                              : "bg-white/10 border-white/10 text-white/70"
                          }`}
                        >
                          {formatEnumLabel(g.level)}
                        </span>
                      </div>
                      <p className="text-sm text-white break-words">
                        {subjects.length > 0
                          ? subjects.join(" + ")
                          : "(no one - invalid rule)"}
                      </p>
                      {g.note && (
                        <p className="text-xs text-white/50 break-words">
                          {g.note}
                        </p>
                      )}
                    </div>
                    <div className="flex flex-col gap-2 shrink-0">
                      <Button
                        size="xs"
                        variant="secondary"
                        onClick={() => startEdit(g)}
                      >
                        Edit
                      </Button>
                      <Button
                        size="xs"
                        variant="danger"
                        onClick={() => handleDelete(g)}
                      >
                        Delete
                      </Button>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </div>

        {/* Form */}
        <AdminSideCard
          title={editingId ? "Edit access rule" : "New access rule"}
          description="Pick an area and a level, then who it is for. Fields left on “Anyone” don’t restrict; every field you set must match."
        >
          <form className="space-y-4" onSubmit={handleSave}>
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-1">
                <label className="text-xs text-white/70" htmlFor="grant-area">
                  Area
                </label>
                <select
                  id="grant-area"
                  name="area"
                  value={form.area}
                  onChange={handleChange}
                  className="field-input"
                >
                  <option value="">All areas</option>
                  {areaOptions.map((o) => (
                    <option key={o.value} value={o.value}>
                      {areaLabel(o.value)}
                    </option>
                  ))}
                </select>
              </div>

              <div className="space-y-1">
                <label className="text-xs text-white/70" htmlFor="grant-level">
                  Level
                </label>
                <select
                  id="grant-level"
                  name="level"
                  required
                  value={form.level}
                  onChange={handleChange}
                  className="field-input"
                >
                  {levelOptions.map((o) => (
                    <option key={o.value} value={o.value}>
                      {o.label}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {!form.area && excludedNote && (
              <p className="text-xs text-white/50">
                “All areas” does not include {excludedNote} - applicant data
                needs its own rule.
              </p>
            )}
            {form.area === "recruitment" && (
              <p className="text-xs text-white/50">
                Recruitment: Read = screener (sees only applications assigned to
                them), Write = manages all of recruitment.
              </p>
            )}

            <fieldset className="space-y-3 rounded-xl border border-white/10 p-4">
              <legend className="px-1 text-xs text-white/70">Who</legend>

              <div className="space-y-1">
                <label className="text-xs text-white/70" htmlFor="grant-member">
                  Person
                </label>
                <select
                  id="grant-member"
                  name="memberId"
                  value={form.memberId}
                  onChange={handleChange}
                  className="field-input"
                >
                  <option value="">Anyone</option>
                  {memberChoices.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.name}
                      {m.status && m.status !== "active"
                        ? ` (${formatEnumLabel(m.status)})`
                        : ""}
                    </option>
                  ))}
                </select>
              </div>

              <div className="space-y-1">
                <label
                  className="text-xs text-white/70"
                  htmlFor="grant-membership"
                >
                  Membership type
                </label>
                <select
                  id="grant-membership"
                  name="membershipType"
                  value={form.membershipType}
                  onChange={handleChange}
                  className="field-input"
                >
                  <option value="">Any</option>
                  {membershipOptions.map((o) => (
                    <option key={o.value} value={o.value}>
                      {o.label}
                    </option>
                  ))}
                </select>
              </div>

              <div className="space-y-1">
                <label
                  className="text-xs text-white/70"
                  htmlFor="grant-department"
                >
                  Department
                </label>
                <select
                  id="grant-department"
                  name="departmentSlug"
                  value={form.departmentSlug}
                  onChange={handleChange}
                  className="field-input"
                >
                  <option value="">Any</option>
                  {data.departments.map((d) => (
                    <option key={d.slug} value={d.slug}>
                      {d.name}
                    </option>
                  ))}
                </select>
              </div>

              <div className="space-y-1">
                <label className="text-xs text-white/70" htmlFor="grant-project">
                  Project
                </label>
                <select
                  id="grant-project"
                  name="projectId"
                  value={form.projectId}
                  onChange={handleChange}
                  className="field-input"
                >
                  <option value="">Any</option>
                  {data.projects.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </select>
              </div>
            </fieldset>

            <div className="space-y-1">
              <label className="text-xs text-white/70" htmlFor="grant-note">
                Note (optional)
              </label>
              <input
                id="grant-note"
                name="note"
                type="text"
                value={form.note}
                onChange={handleChange}
                className="field-input"
                placeholder="Why this rule exists"
              />
            </div>

            <p className="text-xs text-white/60" aria-live="polite">
              {hasSubject ? (
                <>
                  <span className="text-white">{formSubjects.join(" + ")}</span>{" "}
                  {LEVEL_HINTS[form.level] ?? `get ${form.level} access to`}{" "}
                  <span className="text-white">{areaLabel(form.area)}</span>.
                  Only members with status active or inactive count.
                </>
              ) : (
                "Pick at least one of: person, membership type, department or project."
              )}
            </p>

            <div className="flex justify-end gap-2 pt-2">
              {editingId && (
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  onClick={startNew}
                >
                  Cancel
                </Button>
              )}
              <Button
                type="submit"
                variant="primary"
                size="sm"
                disabled={saving || !hasSubject}
              >
                {saving ? "Saving…" : editingId ? "Save rule" : "Add rule"}
              </Button>
            </div>
          </form>
        </AdminSideCard>
      </div>
    </AdminLayout>
  );
}
