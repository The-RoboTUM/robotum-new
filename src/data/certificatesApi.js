// src/data/certificatesApi.js
// Membership certificates (migrations 0014 + 0015): members request, Board
// signs, requester downloads. Status changes only go through RPCs; RLS decides
// which requests a user sees (own, for them, or everything for Board).
import { supabase } from "@lib/supabaseClient";
import { logger } from "@utils/logger";

export const CERTIFICATES_BUCKET = "certificates";
export const SIGNATURES_BUCKET = "signatures";
export const MAX_SIGNATURE_FILE_SIZE_BYTES = 2 * 1024 * 1024;
export const SIGNATURE_MIME_TYPES = ["image/png", "image/jpeg"];

export const CERTIFICATE_STATUS = {
  PENDING: "pending",
  SIGNED: "signed",
  DECLINED: "declined",
  WITHDRAWN: "withdrawn",
};

const REQUEST_SELECT = `
  id,
  member_id,
  requested_by,
  requested_by_name,
  full_name,
  projects,
  role_title,
  start_month,
  hours_per_week,
  request_reason,
  notify_board_member,
  notify_board_member_name,
  board_notified_at,
  requester_notified_at,
  status,
  created_at,
  withdrawn_at,
  signed_by,
  signer_name,
  signed_on,
  pdf_path,
  declined_at,
  decline_reason
`;

function normalizeRequest(row) {
  return {
    id: row.id,
    memberId: row.member_id,
    requestedBy: row.requested_by,
    requestedByName: row.requested_by_name ?? "",
    fullName: row.full_name ?? "",
    projects: row.projects ?? [],
    roleTitle: row.role_title ?? "",
    startMonth: row.start_month,
    hoursPerWeek: row.hours_per_week == null ? null : Number(row.hours_per_week),
    requestReason: row.request_reason ?? "",
    notifyBoardMember: row.notify_board_member,
    notifyBoardMemberName: row.notify_board_member_name ?? "",
    boardNotifiedAt: row.board_notified_at,
    requesterNotifiedAt: row.requester_notified_at,
    status: row.status,
    createdAt: row.created_at,
    withdrawnAt: row.withdrawn_at,
    signedBy: row.signed_by,
    // Issued directly by a Board member (0016) instead of requested.
    issued: Boolean(row.signed_by && row.signed_by === row.requested_by),
    signerName: row.signer_name ?? "",
    signedOn: row.signed_on,
    pdfPath: row.pdf_path,
    declinedAt: row.declined_at,
    declineReason: row.decline_reason ?? "",
  };
}

function normalizePerson(person) {
  if (!person?.id) return null;
  return {
    id: person.id,
    fullName: person.full_name ?? "",
    email: person.email ?? "",
    // Board members only: the role printed on their certificate (Board
    // membership title, set by the server; empty for everyone else).
    title: person.title ?? "",
    projects: Array.isArray(person.projects) ? person.projects : [],
  };
}

/**
 * Everything the page needs to pick a view and fill the request form.
 * `person.projects` = their current projects (the form's preselection);
 * `allProjects` = every project of any status, to pick from.
 * @returns {Promise<{ member: object|null, isBoard: boolean,
 *   leadMembers: object[], allProjects: { name: string, status: string }[],
 *   boardMembers: { id: string, fullName: string }[] }>}
 */
export async function fetchCertificateContext() {
  const { data, error } = await supabase.rpc("certificate_context");
  if (error) throw error;
  return {
    member: normalizePerson(data?.member),
    isBoard: Boolean(data?.is_board),
    leadMembers: (data?.lead_members ?? []).map(normalizePerson).filter(Boolean),
    boardMembers: (data?.board_members ?? [])
      .filter((b) => b?.id)
      .map((b) => ({ id: b.id, fullName: b.full_name ?? "" })),
    allProjects: (data?.projects ?? [])
      .filter((p) => p?.name)
      .map((p) => ({ name: p.name, status: p.status ?? "" })),
  };
}

/** Requests the user made or that are about them, newest first. */
export async function fetchMyCertificateRequests(memberId) {
  if (!memberId) return [];
  const { data, error } = await supabase
    .from("certificate_requests")
    .select(REQUEST_SELECT)
    .or(`requested_by.eq.${memberId},member_id.eq.${memberId}`)
    .order("created_at", { ascending: false });
  if (error) throw error;
  return (data ?? []).map(normalizeRequest);
}

/** Board: requests with one status (RLS lets Board see all). */
export async function fetchCertificateRequestsByStatus(status) {
  const { data, error } = await supabase
    .from("certificate_requests")
    .select(REQUEST_SELECT)
    .eq("status", status)
    .order(status === CERTIFICATE_STATUS.PENDING ? "created_at" : "signed_on", {
      ascending: status === CERTIFICATE_STATUS.PENDING,
    });
  if (error) throw error;
  return (data ?? []).map(normalizeRequest);
}

export async function createCertificateRequest({
  memberId,
  fullName,
  projects,
  startMonth, // "YYYY-MM"
  hoursPerWeek,
  requestReason,
  notifyBoardMemberId,
}) {
  const { data, error } = await supabase.rpc("create_certificate_request", {
    p_member_id: memberId,
    p_full_name: (fullName ?? "").trim(),
    p_projects: projects,
    p_start_month: `${startMonth}-01`,
    p_hours_per_week: Number(hoursPerWeek),
    p_notify_board_member: notifyBoardMemberId,
    p_request_reason: (requestReason ?? "").trim() || null,
  });
  if (error) throw error;
  return data;
}

export async function withdrawCertificateRequest(requestId) {
  const { error } = await supabase.rpc("withdraw_certificate_request", {
    p_id: requestId,
  });
  if (error) throw error;
}

export async function declineCertificateRequest(requestId, reason) {
  const { error } = await supabase.rpc("decline_certificate_request", {
    p_id: requestId,
    p_reason: (reason ?? "").trim(),
  });
  if (error) throw error;
}

// "Failed to fetch" = the browser got no readable answer (offline, blocked by
// an extension, or the request was cut off). Say which step it was.
function stepError(step, error) {
  logger.error(`Certificates: ${step} failed`, error);
  const network = /failed to fetch|load failed|networkerror/i.test(error?.message ?? "");
  const detail = network
    ? "the request didn't reach Supabase (network error, or blocked by a browser extension such as an ad blocker)"
    : error?.message || "unknown error";
  const wrapped = new Error(`${step} failed: ${detail}.`);
  wrapped.cause = error;
  return wrapped;
}

// A UUID v4 (also used as a row id, so it must be a real UUID).
function uniqueId() {
  if (typeof crypto !== "undefined" && crypto.randomUUID) return crypto.randomUUID();
  const b = crypto.getRandomValues(new Uint8Array(16));
  b[6] = (b[6] & 0x0f) | 0x40;
  b[8] = (b[8] & 0x3f) | 0x80;
  const h = [...b].map((x) => x.toString(16).padStart(2, "0")).join("");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

/**
 * Board: upload the finished PDF, then mark the request signed. If marking
 * fails (e.g. it was withdrawn meanwhile) the upload is removed again.
 * @param {{ requestId: string, pdfBytes: Uint8Array, signedOn: string }} args
 *   signedOn = "YYYY-MM-DD", the date printed on the PDF.
 */
export async function signCertificateRequest({ requestId, pdfBytes, signedOn }) {
  const path = `${requestId}/${uniqueId()}.pdf`;
  const { error: uploadError } = await supabase.storage
    .from(CERTIFICATES_BUCKET)
    .upload(path, new Blob([pdfBytes], { type: "application/pdf" }), {
      contentType: "application/pdf",
      upsert: false,
    });
  if (uploadError) throw uploadError;

  const { error } = await supabase.rpc("sign_certificate_request", {
    p_id: requestId,
    p_pdf_path: path,
    p_signed_on: signedOn,
  });
  if (error) {
    const { error: cleanupError } = await supabase.storage
      .from(CERTIFICATES_BUCKET)
      .remove([path]);
    if (cleanupError) {
      logger.warn("Could not remove unused certificate PDF:", cleanupError);
    }
    throw error;
  }
}

/**
 * Board: everyone a certificate can be issued for (not deleted, not self),
 * with their current projects for the form's preselection.
 * @returns {Promise<{ id: string, fullName: string, status: string, title: string, projects: string[] }[]>}
 */
export async function fetchCertificateIssueMembers() {
  const { data, error } = await supabase.rpc("certificate_issue_members");
  if (error) throw error;
  return (data ?? [])
    .filter((m) => m?.id)
    .map((m) => ({
      id: m.id,
      fullName: m.full_name ?? "",
      status: m.status ?? "",
      title: m.title ?? "",
      projects: Array.isArray(m.projects) ? m.projects : [],
    }));
}

/**
 * Board: issue a certificate directly (migration 0016). The signed PDF is
 * uploaded first, then issue_certificate() inserts the row as signed. If that
 * fails the upload is removed again, so nothing is left behind.
 * @returns {Promise<string>} the new certificate's id
 */
export async function issueCertificate({
  memberId,
  fullName,
  projects,
  startMonth, // "YYYY-MM"
  hoursPerWeek,
  signedOn, // "YYYY-MM-DD", the date printed on the PDF
  pdfBytes,
}) {
  const id = uniqueId();
  const path = `${id}/${uniqueId()}.pdf`;
  const { error: uploadError } = await supabase.storage
    .from(CERTIFICATES_BUCKET)
    .upload(path, new Blob([pdfBytes], { type: "application/pdf" }), {
      contentType: "application/pdf",
      upsert: false,
    });
  if (uploadError) throw stepError("Uploading the certificate", uploadError);

  const { error } = await supabase.rpc("issue_certificate", {
    p_id: id,
    p_member_id: memberId,
    p_full_name: (fullName ?? "").trim(),
    p_projects: projects,
    p_start_month: `${startMonth}-01`,
    p_hours_per_week: Number(hoursPerWeek),
    p_pdf_path: path,
    p_signed_on: signedOn,
  });
  if (error) {
    const { error: cleanupError } = await supabase.storage
      .from(CERTIFICATES_BUCKET)
      .remove([path]);
    if (cleanupError) {
      logger.warn("Could not remove unused certificate PDF:", cleanupError);
    }
    throw error;
  }
  return id;
}

/** The signed PDF as a Blob. */
export async function downloadCertificatePdf(pdfPath) {
  const { data, error } = await supabase.storage
    .from(CERTIFICATES_BUCKET)
    .download(pdfPath);
  if (error) throw error;
  return data;
}

/** Board: own signature image as a Blob, or null if none uploaded yet. */
export async function fetchMySignature(memberId) {
  if (!memberId) return null;
  const { data, error } = await supabase
    .from("board_signatures")
    .select("image_path, updated_at")
    .eq("member_id", memberId)
    .maybeSingle();
  if (error) throw error;
  if (!data?.image_path) return null;

  const { data: blob, error: downloadError } = await supabase.storage
    .from(SIGNATURES_BUCKET)
    .download(data.image_path);
  if (downloadError) throw downloadError;
  return { path: data.image_path, updatedAt: data.updated_at, blob };
}

/** Board: upload a new signature image (new file each time) and drop the old one. */
export async function uploadMySignature(memberId, file, previousPath) {
  if (!SIGNATURE_MIME_TYPES.includes(file?.type)) {
    throw new Error("Please choose a PNG or JPG image.");
  }
  if (file.size > MAX_SIGNATURE_FILE_SIZE_BYTES) {
    throw new Error("The image is larger than 2 MB.");
  }
  const ext = file.type === "image/png" ? "png" : "jpg";
  const path = `${memberId}/${uniqueId()}.${ext}`;

  const { error: uploadError } = await supabase.storage
    .from(SIGNATURES_BUCKET)
    .upload(path, file, { contentType: file.type, upsert: false });
  if (uploadError) throw stepError("Uploading the image", uploadError);

  const { error } = await supabase.from("board_signatures").upsert(
    { member_id: memberId, image_path: path, updated_at: new Date().toISOString() },
    { onConflict: "member_id" },
  );
  if (error) {
    await supabase.storage.from(SIGNATURES_BUCKET).remove([path]);
    throw stepError("Saving the signature", error);
  }

  if (previousPath && previousPath !== path) {
    const { error: removeError } = await supabase.storage
      .from(SIGNATURES_BUCKET)
      .remove([previousPath]);
    if (removeError) logger.warn("Could not remove old signature:", removeError);
  }
}

/**
 * Board: delete the own signature (row and image), e.g. to draw or upload a
 * new one from scratch. Certificates already signed keep their PDF.
 */
export async function deleteMySignature(memberId, path) {
  const { error } = await supabase.from("board_signatures").delete().eq("member_id", memberId);
  if (error) throw stepError("Deleting the signature", error);

  if (path) {
    const { error: removeError } = await supabase.storage.from(SIGNATURES_BUCKET).remove([path]);
    if (removeError) logger.warn("Could not remove signature image:", removeError);
  }
}
