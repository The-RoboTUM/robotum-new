// Own projects. Joining, leaving and changing the role are requests that the
// project lead or the Board decides (request_project_change, migration 0020).
import { useState } from "react";
import { Link } from "react-router-dom";
import Button from "@components/ui/Button";
import { MemberTag } from "@components/admin/members/memberUi";
import { PROFILE_REQUEST_FIELDS } from "@data";
import { formatEnumLabel } from "@utils/formatCategory";
import { Card, LINK_CLASS, Muted } from "./profileUi";
import ProjectRequestForm from "./ProjectRequestForm";
import RequestNote from "./RequestNote";
import { isPending, latestProjectRequest, latestRequest } from "./requestUtils";

const { PROJECT_JOIN, PROJECT_UPDATE, PROJECT_LEAVE, ASSIGNMENTS } =
  PROFILE_REQUEST_FIELDS;

export default function ProjectsCard({
  profile,
  requests,
  canEdit,
  onSaved,
  onError,
}) {
  const { projects } = profile;
  const [form, setForm] = useState(null); // { type, project? }

  const ownIds = new Set(projects.map((p) => p.id));
  // Newest request per project they are not on (join requests).
  const joinRequests = requests.filter(
    (r) =>
      r.field === PROJECT_JOIN &&
      !ownIds.has(r.projectId) &&
      latestProjectRequest(requests, r.projectId) === r,
  );
  const noteProps = { onSaved, onError };

  const requestForm = form && (
    <ProjectRequestForm
      key={`${form.type}-${form.project?.id}`}
      type={form.type}
      project={form.project}
      pendingProjectIds={joinRequests.filter(isPending).map((r) => r.projectId)}
      onClose={() => setForm(null)}
      onSent={() => {
        setForm(null);
        onSaved("Request sent.");
      }}
      onError={onError}
    />
  );

  return (
    <Card
      id="profile-projects"
      title="Projects"
      action={
        canEdit &&
        !form && (
          <Button
            size="xs"
            variant="secondary"
            onClick={() => setForm({ type: PROJECT_JOIN })}
          >
            Request to join
          </Button>
        )
      }
    >
      {form?.type === PROJECT_JOIN && <div className="mb-4">{requestForm}</div>}

      {projects.length === 0 ? (
        <Muted>You aren’t assigned to a project yet.</Muted>
      ) : (
        <ul className="space-y-3">
          {projects.map((p) => {
            const request = latestProjectRequest(requests, p.id);
            // Leads without an assignment have no role to change here.
            const assigned = Boolean(p.role || p.department);
            return (
              <li key={p.id} className="card-inset p-4">
                <div className="flex flex-wrap items-center gap-2">
                  {p.slug ? (
                    <Link
                      to={`/projects/${p.slug}`}
                      className={`text-sm font-medium ${LINK_CLASS}`}
                    >
                      {p.name}
                    </Link>
                  ) : (
                    <span className="text-sm font-medium text-white">{p.name}</span>
                  )}
                  {p.isLead && <MemberTag>Project lead</MemberTag>}
                  {p.status && <MemberTag>{formatEnumLabel(p.status)}</MemberTag>}
                </div>
                <p className="mt-1 text-xs text-white/60">
                  {[p.role, p.department, formatEnumLabel(p.category)]
                    .filter(Boolean)
                    .join(" · ")}
                </p>
                <RequestNote request={request} {...noteProps} />
                {canEdit && assigned && !isPending(request) && !form && (
                  <div className="mt-3 flex flex-wrap gap-2">
                    <Button
                      size="xs"
                      variant="secondary"
                      onClick={() => setForm({ type: PROJECT_UPDATE, project: p })}
                    >
                      Change role
                    </Button>
                    {!p.isLead && (
                      <Button
                        size="xs"
                        variant="secondary"
                        onClick={() => setForm({ type: PROJECT_LEAVE, project: p })}
                      >
                        Leave
                      </Button>
                    )}
                  </div>
                )}
                {form?.project?.id === p.id && <div className="mt-3">{requestForm}</div>}
              </li>
            );
          })}
        </ul>
      )}

      {joinRequests.map((r) => (
        <RequestNote key={r.id} request={r} {...noteProps} />
      ))}
      {/* Old free-text requests, until they are decided. */}
      <RequestNote request={latestRequest(requests, ASSIGNMENTS)} {...noteProps} />
    </Card>
  );
}
