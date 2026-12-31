import { createHash } from 'node:crypto';
import { decryptBuffer, encryptBuffer } from '../middleware/dataEncryption';

const envelope = Buffer.from('SIHSALUS-FUA-PDF-1\n', 'ascii');
const pdf = Buffer.from('%PDF-', 'ascii');

export function requireArchiveKey(): string {
    const key = process.env.ENCRYPTION_KEY;
    if (!key || !key.trim() || key === '123456789012') {
        throw new Error('A configured ENCRYPTION_KEY is required for FUA PDF storage');
    }
    return key;
}

// Read deployed PDFs as-is. Never rewrite them, including their signed metadata.
export function readStoredPdf(content: Buffer, protectedOnly = false): Buffer {
    if (!protectedOnly && content.subarray(0, pdf.length).equals(pdf)) return content;
    if (!content.subarray(0, envelope.length).equals(envelope)) {
        throw new Error('Unknown FUA PDF storage format');
    }
    const decrypted = decryptBuffer(requireArchiveKey(), content.subarray(envelope.length));
    if (!decrypted?.subarray(0, pdf.length).equals(pdf)) {
        throw new Error('Invalid FUA PDF');
    }
    return decrypted;
}

// Encrypt after signing so the caller gets the exact original bytes on download.
export function protectStoredPdf(content: Buffer): Buffer {
    if (!content.subarray(0, pdf.length).equals(pdf)) {
        throw new Error('Invalid FUA PDF');
    }
    return Buffer.concat([envelope, encryptBuffer(requireArchiveKey(), content)]);
}

// Before exact copies, the required output BLOB was always this placeholder.
// Only those visits may be re-rendered. Unknown or damaged references must fail closed.
const legacyOutput = Buffer.from('Hello, I am stored as a blob!');
export const signedCopyTag = 'signed-copy-v1';

export function isLegacyOutput(output: Buffer): boolean {
    return Buffer.isBuffer(output) && output.equals(legacyOutput);
}

// Keep the signed PDF only in the protected archive. The visit records its fingerprint
// so a valid PDF belonging to another visit cannot be served as this visit's copy.
export function signedOutput(content: Buffer): Buffer {
    const digest = createHash('sha256').update(content).digest('hex');
    return Buffer.from(signedCopyTag + ':' + digest, 'ascii');
}
