// src/pages/admin/AdminMembershipCertification.jsx
// Membership certificates (migrations 0014 + 0015).
// - Board members (membership_type Board): sign or decline requests, or issue
//   and sign a certificate for any member directly (migration 0016).
// - Everyone else: request a certificate (project leads also for members of
//   their projects) and follow it in "My requests" until it can be downloaded.
import { useState } from "react";
import AdminLayout from "@components/admin/AdminLayout";
import AdminBanner from "@components/admin/AdminBanner";
import BoardQueue from "@components/admin/certificates/BoardQueue";
import RequestForm from "@components/admin/certificates/RequestForm";
import RequestInbox from "@components/admin/certificates/RequestInbox";
import { useAsyncData } from "@hooks/useAsyncData";
import { fetchCertificateContext, fetchMyCertificateRequests } from "@data";

function RequesterView({ member, leadMembers, allProjects, boardMembers }) {
  const [successMsg, setSuccessMsg] = useState("");
  const [actionError, setActionError] = useState("");
  const requests = useAsyncData(() => fetchMyCertificateRequests(member.id), [member.id], {
    errorMessage: "Failed to load your requests.",
    initialData: [],
  });

  const handleChanged = (message) => {
    if (message) {
      setActionError("");
      setSuccessMsg(message);
    }
    requests.reload();
  };
  const handleError = (message) => {
    setSuccessMsg("");
    setActionError(message);
  };

  return (
    <>
      <AdminBanner message={requests.error || actionError} />
      <AdminBanner message={successMsg} tone="success" />
      <RequestForm
        member={member}
        leadMembers={leadMembers}
        allProjects={allProjects}
        boardMembers={boardMembers}
        onCreated={handleChanged}
        onError={handleError}
      />
      <RequestInbox
        requests={requests.data ?? []}
        loading={requests.loading}
        memberId={member.id}
        onChanged={handleChanged}
        onError={handleError}
      />
    </>
  );
}

export default function AdminMembershipCertification() {
  const { data, loading, error } = useAsyncData(fetchCertificateContext, [], {
    errorMessage:
      "Failed to load certificates. Have migrations 0014 and 0015 been applied?",
  });
  const isBoard = Boolean(data?.isBoard);

  return (
    <AdminLayout
      title="Membership Certification"
      description={
        isBoard
          ? "Sign or decline certificate requests, or issue and sign a certificate for a member directly. Signed certificates are sent as a PDF."
          : "Request a certificate confirming your membership and contribution. A board member signs it, then you can download it here."
      }
    >
      <AdminBanner message={error} />
      {loading && !data ? (
        <p className="text-sm text-white/60">Loading…</p>
      ) : !data ? null : !data.member ? (
        <div className="card-surface p-6 text-sm text-white/70">
          Your login email doesn’t match any member’s roboTUM email, so you
          can’t request or sign certificates. Ask an operations admin to check
          your member profile.
        </div>
      ) : isBoard ? (
        <BoardQueue member={data.member} allProjects={data.allProjects} />
      ) : (
        <RequesterView
          member={data.member}
          leadMembers={data.leadMembers}
          allProjects={data.allProjects}
          boardMembers={data.boardMembers}
        />
      )}
    </AdminLayout>
  );
}
