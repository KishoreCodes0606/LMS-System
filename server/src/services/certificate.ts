import { X509Certificate } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { generate } from 'selfsigned';

export interface Certificate {
  key: string;
  cert: string;
}

const DAY = 86_400_000;
/** Phones refuse a certificate that lasts much longer than a year. */
const LIFETIME_DAYS = 365;

/** Still valid tomorrow, and made for every address this computer has now. */
function usable(cert: string, addresses: string[]): boolean {
  try {
    const parsed = new X509Certificate(cert);
    return new Date(parsed.validTo).getTime() > Date.now() + DAY && addresses.every((address) => parsed.checkIP(address) !== undefined);
  } catch {
    return false;
  }
}

/**
 * The certificate for the Wi-Fi mode. It is made on this computer and kept, so a phone that has
 * accepted it once is not asked again. It vouches for this server only: nothing is installed on
 * the phone, and the key cannot be used to sign for any other site.
 */
export async function lanCertificate(folder: string, addresses: string[]): Promise<Certificate> {
  const keyFile = path.join(folder, 'lan-key.pem');
  const certFile = path.join(folder, 'lan-cert.pem');
  if (fs.existsSync(keyFile) && fs.existsSync(certFile)) {
    const kept = { key: fs.readFileSync(keyFile, 'utf8'), cert: fs.readFileSync(certFile, 'utf8') };
    if (usable(kept.cert, addresses)) return kept;
  }
  const made = await generate([{ name: 'commonName', value: 'SmartLearn on your Wi-Fi' }], {
    keySize: 2048,
    algorithm: 'sha256',
    notBeforeDate: new Date(Date.now() - DAY),
    notAfterDate: new Date(Date.now() + LIFETIME_DAYS * DAY),
    extensions: [
      { name: 'basicConstraints', cA: false },
      { name: 'keyUsage', digitalSignature: true, keyEncipherment: true },
      { name: 'extKeyUsage', serverAuth: true },
      { name: 'subjectAltName', altNames: [{ type: 2, value: 'localhost' }, ...addresses.map((ip) => ({ type: 7 as const, ip }))] },
    ],
  });
  fs.mkdirSync(folder, { recursive: true });
  fs.writeFileSync(keyFile, made.private, { mode: 0o600 });
  fs.writeFileSync(certFile, made.cert);
  return { key: made.private, cert: made.cert };
}
