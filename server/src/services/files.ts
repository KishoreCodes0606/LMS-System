import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import multer from 'multer';
import { config } from '../config.js';
import { HttpError } from '../http.js';

const allowedExtensions = new Set(['.pdf', '.txt', '.md', '.csv']);

const storage = multer.diskStorage({
  destination: (_req, _file, cb) => cb(null, config.uploadDir),
  filename: (_req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase();
    cb(null, `${Date.now()}-${crypto.randomBytes(6).toString('hex')}${ext}`);
  },
});

export const upload = multer({
  storage,
  limits: { fileSize: 10 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase();
    if (!allowedExtensions.has(ext)) {
      cb(new HttpError(400, 'Only PDF, TXT, MD and CSV files are supported'));
      return;
    }
    cb(null, true);
  },
});

/** Extract plain text from an uploaded file for AI indexing. */
export async function extractText(filePath: string): Promise<string> {
  const ext = path.extname(filePath).toLowerCase();
  if (ext === '.txt' || ext === '.md' || ext === '.csv') {
    const text = fs.readFileSync(filePath, 'utf8');
    return text.trim();
  }
  if (ext === '.pdf') {
    const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
    const data = new Uint8Array(fs.readFileSync(filePath));
    const doc = await pdfjs.getDocument({ data, useSystemFonts: true }).promise;
    const parts: string[] = [];
    for (let page = 1; page <= doc.numPages; page += 1) {
      const pageObj = await doc.getPage(page);
      const content = await pageObj.getTextContent();
      const text = content.items
        .map((item: unknown) => ('str' in (item as object) ? (item as { str: string }).str : ''))
        .join(' ');
      parts.push(text);
    }
    await doc.destroy();
    return parts.join('\n').replace(/[ \t]+/g, ' ').trim();
  }
  throw new HttpError(400, 'Unsupported file type');
}

export function filePathFor(storedName: string): string {
  const safe = path.basename(storedName);
  return path.join(config.uploadDir, safe);
}

export function removeFile(storedName: string | null | undefined): void {
  if (!storedName) return;
  try {
    fs.unlinkSync(filePathFor(storedName));
  } catch {
    /* file may already be gone */
  }
}
