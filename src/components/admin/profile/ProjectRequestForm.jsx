// Ask to join a project, change the role in it, or leave it.
import { useState } from "react";
import Button from "@components/ui/Button";
import AdminBanner from "@components/admin/AdminBanner";
import {
  fetchProjectRequestOptions,
  PROFILE_REQUEST_FIELDS,
  requestProjectChange,
} from "@data";
import { useAsyncData } from "@hooks/useAsyncData";
import { logger } from "@utils/logger";
import { Field, Muted } from "./profileUi";

const { PROJECT_JOIN, PROJECT_LEAVE } = PROFILE_REQUEST_FIELDS;

export default function ProjectRequestForm({
  type,
  project,
  pendingProjectIds,
  onClose,
  onSent,
  onError,
}) {
  const joining = type === PROJECT_JOIN;
  const leaving = type === PROJECT_LEAVE;
  const { data, loading, error } = useAsyncData(fetchProjectRequestOptions, [], {
    errorMessage: "Failed to load the projects. Please try again.",
  });
  const [form, setForm] = useState({
    projectId: project?.id ?? "",
    role: project?.role ?? "",
    departmentSlug: null, // null = not touched, use the current department
    note: "",
  });
  const [sending, setSending] = useState(false);

  const set = (name) => (event) =>
    setForm((prev) => ({ ...prev, [name]: event.target.value }));

  if (loading && !data) return <Muted>Loading…</Muted>;
  if (error) return <AdminBanner message={error} />;

  const joinable = data.projects.filter((p) => !pendingProjectIds.includes(p.id));
  // The profile only has the department's name.
  const currentSlug =
    data.departments.find((d) => d.name === project?.department)?.slug ?? "";
  const departmentSlug = form.departmentSlug ?? currentSlug;

  const handleSubmit = async (event) => {
    event.preventDefault();
    setSending(true);
    try {
      await requestProjectChange({ ...form, type, departmentSlug });
      onSent();
    } catch (err) {
      logger.error("Error sending project request:", err);
      onError(err.message || "Could not send the request.");
      setSending(false);
    }
  };

  return (
    <form className="space-y-4" onSubmit={handleSubmit}>
      {joining && (
        <Field htmlFor="project-request-project" label="Project">
          <select
            id="project-request-project"
            required
            value={form.projectId}
            onChange={set("projectId")}
            className="field-input"
          >
            <option value="">Choose a project</option>
            {joinable.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        </Field>
      )}
      {leaving ? (
        <p className="text-sm text-white/70">
          Once approved, you are taken off {project.name} and lose its Google,
          Slack and Notion access.
        </p>
      ) : (
        <>
          <Field htmlFor="project-request-role" label="Role">
            <input
              id="project-request-role"
              type="text"
              required
              maxLength={100}
              placeholder="e.g. Software Developer"
              value={form.role}
              onChange={set("role")}
              className="field-input"
            />
          </Field>
          <Field htmlFor="project-request-department" label="Department">
            <select
              id="project-request-department"
              required
              value={departmentSlug}
              onChange={set("departmentSlug")}
              className="field-input"
            >
              <option value="">Choose a department</option>
              {data.departments.map((d) => (
                <option key={d.slug} value={d.slug}>
                  {d.name}
                </option>
              ))}
            </select>
          </Field>
        </>
      )}
      <Field
        htmlFor="project-request-note"
        label={joining ? "Why do you want to join?" : "Note (optional)"}
        hint="The project lead and the Board can read this."
      >
        <textarea
          id="project-request-note"
          rows={2}
          required={joining}
          maxLength={1000}
          value={form.note}
          onChange={set("note")}
          className="field-input"
        />
      </Field>
      <div className="flex flex-wrap justify-end gap-2">
        <Button size="xs" variant="secondary" disabled={sending} onClick={onClose}>
          Cancel
        </Button>
        <Button type="submit" size="xs" loading={sending}>
          Send request
        </Button>
      </div>
    </form>
  );
}
