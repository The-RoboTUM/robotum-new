// Board: draw or upload the signature image used on every certificate. A
// drawn signature is saved as a transparent PNG, just like an upload, and
// reused for every certificate until it is replaced.
import { useEffect, useRef, useState } from "react";
import clsx from "clsx";
import AdminTabs, { AdminTabPanel } from "@components/admin/AdminTabs";
import Button from "@components/ui/Button";
import { deleteMySignature, uploadMySignature } from "@data";
import { prepareSignatureImage, signatureStrokesToFile } from "@utils/signatureImage";
import SignaturePad from "./SignaturePad";
import { errorText, formatShortDate } from "./certificateUi";

const MODES = [
  { id: "draw", label: "Draw" },
  { id: "upload", label: "Upload image" },
];
const MODE_PREFIX = "signature-mode";

export default function SignatureSettings({ memberId, signature, signatureUrl, onSaved, onError }) {
  const [mode, setMode] = useState("draw");
  const [strokes, setStrokes] = useState([]);
  // Remounts the pad (empty) after saving.
  const [padKey, setPadKey] = useState(0);
  const [file, setFile] = useState(null);
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [fileError, setFileError] = useState("");
  const [preparing, setPreparing] = useState(false);
  const [previewUrl, setPreviewUrl] = useState("");
  const [sourceName, setSourceName] = useState("");
  const [dragOver, setDragOver] = useState(false);
  const inputRef = useRef(null);

  // Preview of the prepared (scaled, re-encoded) image that will be uploaded.
  useEffect(() => {
    if (!file) {
      setPreviewUrl("");
      return undefined;
    }
    const url = URL.createObjectURL(file);
    setPreviewUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [file]);

  const takeImage = async (picked, name) => {
    setFileError("");
    setFile(null);
    setSourceName("");
    if (!picked) return;
    setPreparing(true);
    try {
      setFile(await prepareSignatureImage(picked));
      setSourceName(name || picked.name || "Pasted image");
    } catch (err) {
      setFileError(err?.message || "Could not read this image.");
    } finally {
      setPreparing(false);
    }
  };

  const handleFile = (event) => {
    takeImage(event.target.files?.[0] ?? null);
    // Allow picking the same file again after an error.
    event.target.value = "";
  };

  // Pasting an image (Cmd+V) avoids file-permission problems altogether.
  useEffect(() => {
    if (mode !== "upload") return undefined;
    const onPaste = (event) => {
      const item = [...(event.clipboardData?.items ?? [])].find((i) =>
        i.type.startsWith("image/"),
      );
      if (!item) return;
      event.preventDefault();
      takeImage(item.getAsFile(), "Pasted image");
    };
    window.addEventListener("paste", onPaste);
    return () => window.removeEventListener("paste", onPaste);
  }, [mode]);

  const handleDrop = (event) => {
    event.preventDefault();
    setDragOver(false);
    takeImage(event.dataTransfer?.files?.[0] ?? null);
  };

  const canSave = mode === "draw" ? strokes.length > 0 : Boolean(file);

  const handleSave = async (event) => {
    event.preventDefault();
    if (!canSave) return;
    setSaving(true);
    try {
      const image =
        mode === "draw"
          ? await prepareSignatureImage(await signatureStrokesToFile(strokes))
          : file;
      await uploadMySignature(memberId, image, signature?.path);
      if (mode === "draw") {
        setStrokes([]);
        setPadKey((k) => k + 1);
      } else {
        setFile(null);
        setSourceName("");
      }
      onSaved("Signature saved. It will be used on the certificates you sign.");
    } catch (err) {
      onError(errorText(err, "Could not save the signature."));
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    if (
      !window.confirm(
        "Delete your saved signature? You can draw or upload a new one right after. Certificates you already signed are not affected.",
      )
    ) {
      return;
    }
    setDeleting(true);
    try {
      await deleteMySignature(memberId, signature?.path);
      onSaved("Signature deleted. Add a new one before signing certificates.");
    } catch (err) {
      onError(errorText(err, "Could not delete the signature."));
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div className="grid gap-6 md:grid-cols-2 items-start">
      <div className="card-surface p-6 sm:p-8">
        <h2 className="text-base font-semibold text-white">Your signature</h2>
        <p className="mt-1 text-sm text-white/60">
          Only you can see this image. It is placed on every certificate you sign.
        </p>
        <div className="mt-4 flex h-32 items-center justify-center rounded-xl bg-white p-4">
          {signatureUrl ? (
            <img src={signatureUrl} alt="Your saved signature" className="max-h-full max-w-full object-contain" />
          ) : (
            <span className="text-sm text-black/40">No signature saved yet</span>
          )}
        </div>
        {signature?.updatedAt && (
          <p className="mt-2 text-xs text-white/50">Updated {formatShortDate(signature.updatedAt)}</p>
        )}
        {signature && (
          <Button
            type="button"
            size="sm"
            variant="danger"
            className="mt-4"
            onClick={handleDelete}
            loading={deleting}
            disabled={deleting || saving}
          >
            Delete signature
          </Button>
        )}
      </div>

      <form onSubmit={handleSave} className="card-surface p-6 sm:p-8 space-y-4">
        <h2 className="text-base font-semibold text-white">
          {signatureUrl ? "Replace signature" : "Add your signature"}
        </h2>
        <AdminTabs
          tabs={MODES}
          activeId={mode}
          onChange={setMode}
          label="How to add the signature"
          idPrefix={MODE_PREFIX}
        />
        <AdminTabPanel id={mode} idPrefix={MODE_PREFIX}>
          {mode === "draw" ? (
            <SignaturePad key={padKey} onChange={setStrokes} />
          ) : (
            <>
              <div className="space-y-1.5">
                <p id="cert-signature-label" className="text-xs text-white/70">
                  Signature image
                </p>
                <input
                  ref={inputRef}
                  id="cert-signature-file"
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  onChange={handleFile}
                  className="sr-only"
                  tabIndex={-1}
                  aria-hidden="true"
                />
                <div
                  onDragOver={(e) => {
                    e.preventDefault();
                    setDragOver(true);
                  }}
                  onDragLeave={() => setDragOver(false)}
                  onDrop={handleDrop}
                  className={clsx(
                    "flex flex-wrap items-center gap-3 rounded-lg border border-dashed px-3 py-3 transition",
                    dragOver ? "border-accent bg-accent/10" : "border-white/20 bg-canvas/40",
                  )}
                >
                  <Button
                    type="button"
                    size="sm"
                    variant="secondary"
                    onClick={() => inputRef.current?.click()}
                    aria-describedby="cert-signature-label"
                  >
                    {sourceName ? "Choose another image" : "Choose image"}
                  </Button>
                  <span className="min-w-0 flex-1 truncate text-sm text-white/60" aria-live="polite">
                    {preparing
                      ? "Preparing image…"
                      : sourceName || "or drop it here, or paste it with Cmd+V / Ctrl+V"}
                  </span>
                </div>
                <p className="text-[11px] text-white/45">
                  PNG with a transparent background works best (sign on white paper,
                  photograph it and remove the background). PNG or JPG - large photos
                  are scaled down automatically.
                </p>
                {fileError && (
                  <p role="alert" className="text-xs text-red-300">
                    {fileError}
                  </p>
                )}
              </div>
              {previewUrl && (
                <div className="mt-4 space-y-1.5">
                  <p className="text-xs text-white/70">Will be saved as</p>
                  <div className="flex h-24 items-center justify-center rounded-xl bg-white p-3">
                    <img src={previewUrl} alt="New signature preview" className="max-h-full max-w-full object-contain" />
                  </div>
                </div>
              )}
            </>
          )}
        </AdminTabPanel>
        <Button type="submit" size="sm" loading={saving} disabled={!canSave || saving || preparing}>
          Save signature
        </Button>
      </form>
    </div>
  );
}
