type Detector = { detect: (source: CanvasImageSource) => Promise<Array<{ rawValue: string }>> };
type DetectorClass = { new (options: { formats: string[] }): Detector; getSupportedFormats?: () => Promise<string[]> };

/** Wide enough to read a code from the back of a room, small enough for a slow phone. */
const WIDEST = 800;

/** Reads one frame. Returns the text of a QR code, or null when there is none. */
export type ReadFrame = (video: HTMLVideoElement) => Promise<string | null>;

/**
 * Android Chrome reads QR codes itself. Safari and most desktop browsers do not, so a small
 * reader is downloaded for them the first time the camera opens.
 */
export async function createReader(): Promise<ReadFrame> {
  const Native = (window as unknown as { BarcodeDetector?: DetectorClass }).BarcodeDetector;
  const formats = (await Native?.getSupportedFormats?.().catch(() => [])) ?? [];
  if (Native && formats.includes('qr_code')) {
    const detector = new Native({ formats: ['qr_code'] });
    return async (video) => (await detector.detect(video))[0]?.rawValue || null;
  }

  const { default: jsQR } = await import('jsqr');
  const canvas = document.createElement('canvas');
  const context = canvas.getContext('2d', { willReadFrequently: true });
  return async (video) => {
    if (!context || !video.videoWidth) return null;
    const scale = Math.min(1, WIDEST / Math.max(video.videoWidth, video.videoHeight));
    canvas.width = Math.round(video.videoWidth * scale);
    canvas.height = Math.round(video.videoHeight * scale);
    context.drawImage(video, 0, 0, canvas.width, canvas.height);
    const frame = context.getImageData(0, 0, canvas.width, canvas.height);
    return jsQR(frame.data, frame.width, frame.height, { inversionAttempts: 'dontInvert' })?.data || null;
  };
}

/** Why the camera cannot be used here, or null when it can. */
export function cameraProblem(): string | null {
  if (!window.isSecureContext) return 'The camera needs a secure address. Open this page with https:// in front, or type the six characters.';
  if (!navigator.mediaDevices?.getUserMedia) return 'This browser cannot use the camera. Type the six characters instead.';
  return null;
}
