// Request a certificate (for yourself, or as project lead for a member of
// your projects) and follow it in "My requests". Used as the page for
// non-Board members and, for their own certificate, in the Board's Issue tab.
import { useState } from "react";
import AdminBanner from "@components/admin/AdminBanner";
import { useAsyncData } from "@hooks/useAsyncData";
import { fetchMyCertificateRequests } from "@data";
import RequestForm from "./RequestForm";
import RequestInbox from "./RequestInbox";

/** onChanged (optional): called after a request is sent or withdrawn. */
export default function RequesterView({ member, leadMembers, allProjects, boardMembers, onChanged }) {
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
    onChanged?.();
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
