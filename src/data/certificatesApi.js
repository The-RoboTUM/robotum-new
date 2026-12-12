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

function uniqueId() {
  return typeof crypto !== "undefined" && crypto.randomUUID
    ? crypto.randomUUID()
    : `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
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
