import { afterEach, describe, expect, jest, test } from '@jest/globals';
import { encryptBuffer } from '../middleware/dataEncryption';
import { protectStoredPdf, readStoredPdf } from './storedFuaPdf';

const example = Buffer.from('%PDF-1.7\nexample\n%%EOF');
const testKey = 'synthetic-archive-only';
const protectedPdf = Buffer.concat([
    Buffer.from('SIHSALUS-FUA-PDF-1\n', 'ascii'),
    encryptBuffer(testKey, example),
]);

describe('FUA PDF storage compatibility', () => {
    afterEach(() => { jest.restoreAllMocks(); });

    test('protects the copy and preserves the original PDF bytes', () => {
        jest.replaceProperty(process, 'env', { ENCRYPTION_KEY: testKey });
        const archived = protectStoredPdf(example);
        expect(archived.includes(example)).toBe(false);
        expect(readStoredPdf(archived)).toEqual(example);
    });

    test('reads original files byte for byte, without needing an archive key', () => {
        jest.replaceProperty(process, 'env', {});
        expect(readStoredPdf(example)).toBe(example);
    });

    test('returns the signed PDF in the new storage format', () => {
        jest.replaceProperty(process, 'env', { ENCRYPTION_KEY: testKey });
        expect(readStoredPdf(protectedPdf)).toEqual(example);
    });

    test('never sends an unknown format or unreadable file as a PDF', () => {
        jest.replaceProperty(process, 'env', {});
        expect(() => readStoredPdf(Buffer.from('unknown'))).toThrow();
        expect(() => readStoredPdf(protectedPdf)).toThrow('ENCRYPTION_KEY');
        process.env.ENCRYPTION_KEY = 'other-synthetic-key';
        expect(() => readStoredPdf(protectedPdf)).toThrow();
    });
});
