// Draw a signature with mouse, trackpad, pen or finger. The strokes are kept
// in logical coordinates (SIGNATURE_PAD) so resizing the window keeps the
// drawing; the parent turns them into a PNG with signatureStrokesToFile().
import { useCallback, useEffect, useRef, useState } from "react";
import Button from "@components/ui/Button";
import { SIGNATURE_PAD, drawSignatureStrokes } from "@utils/signatureImage";

/**
 * @param {object} props
 * @param {(strokes: object[][]) => void} props.onChange called after every stroke, undo and clear
 */
export default function SignaturePad({ onChange }) {
  const canvasRef = useRef(null);
  const strokesRef = useRef([]); // finished strokes + the one being drawn
  const drawingRef = useRef(null); // pointerId while drawing
  const [strokeCount, setStrokeCount] = useState(0);

  // Redraw everything at the canvas's current pixel size.
  const redraw = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    drawSignatureStrokes(ctx, strokesRef.current, {
      scale: canvas.width / SIGNATURE_PAD.width,
    });
  }, []);

  // Keep the backing store sharp (device pixels) and redraw on resize.
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return undefined;
    const resize = () => {
      const dpr = window.devicePixelRatio || 1;
      const { width } = canvas.getBoundingClientRect();
      canvas.width = Math.max(1, Math.round(width * dpr));
      canvas.height = Math.round((canvas.width * SIGNATURE_PAD.height) / SIGNATURE_PAD.width);
      redraw();
    };
    resize();
    const observer = new ResizeObserver(resize);
    observer.observe(canvas);
    return () => observer.disconnect();
  }, [redraw]);

  const toPoint = (event) => {
    const rect = canvasRef.current.getBoundingClientRect();
    const pressure = event.pointerType === "pen" && event.pressure > 0 ? event.pressure : 0.5;
    return {
      x: ((event.clientX - rect.left) / rect.width) * SIGNATURE_PAD.width,
      y: ((event.clientY - rect.top) / rect.height) * SIGNATURE_PAD.height,
      p: pressure,
    };
  };

  const commit = (strokes) => {
    strokesRef.current = strokes;
    setStrokeCount(strokes.length);
    redraw();
    onChange?.(strokes);
  };

  const handlePointerDown = (event) => {
    if (event.button !== 0 && event.pointerType === "mouse") return;
    event.preventDefault();
    canvasRef.current.setPointerCapture(event.pointerId);
    drawingRef.current = event.pointerId;
    strokesRef.current = [...strokesRef.current, [toPoint(event)]];
    redraw();
  };

  const handlePointerMove = (event) => {
    if (drawingRef.current !== event.pointerId) return;
    const current = strokesRef.current.at(-1);
    // Coalesced events give the full resolution of fast trackpad/pen moves.
    const events = event.nativeEvent.getCoalescedEvents?.() ?? [];
    for (const e of events.length > 0 ? events : [event]) current.push(toPoint(e));
    redraw();
  };

  const handlePointerUp = (event) => {
    if (drawingRef.current !== event.pointerId) return;
    drawingRef.current = null;
    commit([...strokesRef.current]);
  };

  return (
    <div className="space-y-2">
      <canvas
        ref={canvasRef}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
        role="img"
        aria-label="Signature drawing area. Draw with your mouse, trackpad, pen or finger."
        className="block w-full cursor-crosshair touch-none select-none rounded-xl bg-white"
        style={{ aspectRatio: `${SIGNATURE_PAD.width} / ${SIGNATURE_PAD.height}` }}
      />
      <div className="flex flex-wrap items-center gap-2">
        <Button
          type="button"
          size="sm"
          variant="secondary"
          disabled={strokeCount === 0}
          onClick={() => commit(strokesRef.current.slice(0, -1))}
        >
          Undo
        </Button>
        <Button
          type="button"
          size="sm"
          variant="secondary"
          disabled={strokeCount === 0}
          onClick={() => commit([])}
        >
          Clear
        </Button>
        <span className="text-[11px] text-white/45">
          Sign in the white box. Trackpad: click and hold (or use three-finger drag) while you move.
        </span>
      </div>
    </div>
  );
}
