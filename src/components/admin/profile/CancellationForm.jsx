// Fill in + sign the official NEXT Prototypes "Austrittantrag"; the finished
// PDF goes to the Board as a request to set the account to inactive.
import { useState } from "react";
import Button from "@components/ui/Button";
import SignaturePad from "@components/admin/certificates/SignaturePad";
import { requestMembershipCancellation } from "@data";
import { MEMBER_LIFECYCLE } from "@config/memberLifecycle";
import {
  buildCancellationPdf,
  CANCELLATION_TEMPLATE_URL,
} from "@utils/cancellationPdf";
import { downloadBlob } from "@utils/certificatePdf";
import { logger } from "@utils/logger";
import { signatureStrokesToFile } from "@utils/signatureImage";
import { Field, LINK_CLASS } from "./profileUi";

// What the German form says, in short. Must match the template PDF.
const FORM_STATEMENTS = [
  "You leave NEXT Prototypes e.V. and end your membership.",
  "You withdraw the direct debit authorisation for membership fees.",
  "You agree that your personal data is kept until the legal retention periods end.",
  "You agree that the club keeps the usage rights to photos and videos of you, without a time limit.",
];

export default function CancellationForm({ profile, onClose, onSent, onError }) {
  const [form, setForm] = useState({
    fullName: profile.fullName,
    note: "",
  });
  const [strokes, setStrokes] = useState([]);
  const [busy, setBusy] = useState(false);

  const set = (name) => (event) =>
    setForm((prev) => ({ ...prev, [name]: event.target.value }));

  // Both buttons submit the form, so required fields are checked either way.
  const handleSubmit = async (event) => {
    event.preventDefault();
    const preview = event.nativeEvent.submitter?.value === "preview";
    setBusy(true);
    try {
      const pdfBytes = await buildCancellationPdf({
        fullName: form.fullName,
        signature: await signatureStrokesToFile(strokes),
      });
      if (preview) {
        downloadBlob(
          new Blob([pdfBytes], { type: "application/pdf" }),
          "Austrittantrag-NEXT-Prototypes.pdf",
        );
        return;
      }
      if (
        !window.confirm(
          "Send your cancellation? Once the Board approves it, your account becomes inactive.",
        )
      ) {
        return;
      }
      await requestMembershipCancellation({
        memberId: profile.id,
        pdfBytes,
        note: form.note.trim(),
      });
      onSent();
    } catch (err) {
      logger.error("Cancellation failed:", err);
      onError(err.message || "Could not send your cancellation.");
    } finally {
      setBusy(false);
    }
  };

  const { days } = MEMBER_LIFECYCLE.signedIn.afterInactive;

  return (
    <form className="mt-3 space-y-4" onSubmit={handleSubmit}>
      <p className="rounded-xl border border-amber-400/40 bg-amber-500/10 px-4 py-3 text-sm text-amber-200">
        Once you are inactive, your roboTUM Google account is suspended after
        about {days} days and then deleted. Save the files you need first.
        Signing in to Google again makes you active again.
      </p>
      <div className="space-y-2 text-sm text-white/70">
        <p>
          You sign the official form (in German).{" "}
          <a
            href={CANCELLATION_TEMPLATE_URL}
            target="_blank"
            rel="noopener noreferrer"
            className={LINK_CLASS}
          >
            Read the full form
          </a>
          . In short:
        </p>
        <ul className="list-disc space-y-1 pl-5">
          {FORM_STATEMENTS.map((statement) => (
            <li key={statement}>{statement}</li>
          ))}
        </ul>
        <p className="text-xs text-white/50">
          You may object to the last two points. The club needs that in writing,
          separately from this form.
        </p>
      </div>
      <Field htmlFor="cancel-fullName" label="First and last name">
        <input
          id="cancel-fullName"
          type="text"
          required
          autoComplete="name"
          maxLength={200}
          value={form.fullName}
          onChange={set("fullName")}
          className="field-input"
        />
      </Field>
      <Field
        htmlFor="cancel-note"
        label="Note for the Board (optional)"
        hint="Not printed on the form."
      >
        <input
          id="cancel-note"
          type="text"
          maxLength={1000}
          value={form.note}
          onChange={set("note")}
          className="field-input"
        />
      </Field>
      <div className="space-y-1">
        <p className="text-xs text-white/70">Signature</p>
        <SignaturePad onChange={setStrokes} />
      </div>
      <div className="flex flex-wrap justify-end gap-2">
        <Button size="sm" variant="secondary" disabled={busy} onClick={onClose}>
          Cancel
        </Button>
        <Button
          type="submit"
          value="preview"
          size="sm"
          variant="secondary"
          disabled={busy || strokes.length === 0}
        >
          Download PDF
        </Button>
        <Button
          type="submit"
          value="send"
          size="sm"
          loading={busy}
          disabled={strokes.length === 0}
        >
          Send request
        </Button>
      </div>
    </form>
  );
}
