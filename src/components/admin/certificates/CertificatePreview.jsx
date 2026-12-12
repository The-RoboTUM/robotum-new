// Scaled-down on-screen version of the certificate (white A4 "paper").
// Sizes are in cqw (percent of the paper's width) so it scales with its
// container; the numbers mirror the PDF layout in src/utils/certificatePdf.js.
import clsx from "clsx";
import { certificateLogo } from "@assets";
import {
  CERTIFICATE_FOOTER,
  CERTIFICATE_INTRO,
  CERTIFICATE_PLACE,
  CERTIFICATE_RECOGNITION,
  CERTIFICATE_SIGNER_ROLE,
  CERTIFICATE_TITLE_LINES,
  certificateBodySegments,
  formatSignDate,
} from "@utils/certificateText";

const pt = (value) => `${((value / 595.28) * 100).toFixed(3)}cqw`;

function Mark({ show, children }) {
  return (
    <span className={clsx(show && "rounded-[0.15em] bg-yellow-200 px-[0.1em] box-decoration-clone")}>
      {children}
    </span>
  );
}

/**
 * @param {object} props
 * @param {object} props.request     { fullName, projects, startMonth, hoursPerWeek }
 * @param {boolean} [props.highlight] mark the filled-in parts (request form)
 * @param {string} [props.signedOn]   "YYYY-MM-DD"
 * @param {string} [props.signerName]
 * @param {string} [props.signatureUrl] object URL of the signature image
 */
export default function CertificatePreview({
  request,
  highlight = false,
  signedOn,
  signerName,
  signatureUrl,
  className,
}) {
  const body = { fontSize: pt(12.5), lineHeight: pt(18.6) };

  return (
    <div
      className={clsx(
        "@container w-full overflow-hidden rounded-lg bg-white text-[#111] shadow-card-lg",
        className,
      )}
      aria-label="Certificate preview"
      role="img"
    >
      <div
        className="relative aspect-[210/297] w-full font-sans"
        style={{ padding: `${pt(72)} ${pt(76)} 0 ${pt(71)}` }}
      >
        <img
          src={certificateLogo}
          alt=""
          className="ml-auto block"
          style={{ width: pt(156) }}
        />

        <h2 className="font-bold" style={{ fontSize: pt(21), lineHeight: pt(24), marginTop: pt(12) }}>
          {CERTIFICATE_TITLE_LINES.map((line) => (
            <span key={line} className="block">
              {line}
            </span>
          ))}
        </h2>

        <p style={{ ...body, marginTop: pt(40) }}>{CERTIFICATE_INTRO}</p>
        <p className="font-bold" style={{ fontSize: pt(16.5), lineHeight: pt(22), marginTop: pt(18) }}>
          <Mark show={highlight}>{request.fullName?.trim() || "…"}</Mark>
        </p>

        <p className="text-justify" style={{ ...body, marginTop: pt(14) }}>
          {certificateBodySegments(request).map((segment, i) =>
            segment.variable ? (
              <Mark key={i} show={highlight}>
                {segment.text}
              </Mark>
            ) : (
              <span key={i}>{segment.text}</span>
            ),
          )}
        </p>
        <p className="text-justify" style={{ ...body, marginTop: pt(12) }}>
          {CERTIFICATE_RECOGNITION}
        </p>

        <p style={{ ...body, marginTop: pt(54) }}>
          {CERTIFICATE_PLACE},{" "}
          {signedOn ? formatSignDate(signedOn) : <span className="text-black/40">date of signing</span>}
        </p>
        <div className="flex items-end" style={{ height: pt(50), marginTop: pt(4) }}>
          {signatureUrl ? (
            <img
              src={signatureUrl}
              alt=""
              className="object-contain object-left-bottom"
              style={{ maxWidth: pt(160), maxHeight: pt(44) }}
            />
          ) : (
            <span className="text-black/40" style={body}>
              signature
            </span>
          )}
        </div>
        <p style={body}>
          {signerName || <span className="text-black/40">Board member</span>}
        </p>
        <p style={{ ...body, marginTop: pt(5) }}>{CERTIFICATE_SIGNER_ROLE}</p>

        <div className="absolute" style={{ left: pt(71), top: pt(645) }}>
          <p className="font-bold" style={{ fontSize: pt(9.5) }}>
            {CERTIFICATE_FOOTER.heading}
          </p>
          <div style={{ fontSize: pt(9), lineHeight: pt(13.4), marginTop: pt(14) }}>
            {CERTIFICATE_FOOTER.address.map((line) => (
              <p key={line}>{line}</p>
            ))}
            <p style={{ marginTop: pt(13) }}>{CERTIFICATE_FOOTER.website}</p>
          </div>
        </div>
      </div>
    </div>
  );
}
