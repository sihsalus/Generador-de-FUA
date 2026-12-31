import { afterEach, beforeEach, describe, expect, jest, test } from '@jest/globals';
import FUAFromVisitPDFImplementation from '../implementation/sequelize/FUAFromVisitPDFImplementation';
import FUAFromVisitPDFService from './FUAFromVisitPDFService';
import FUAFromVisitService from './FUAFromVisitService';
import { signedCopyTag, signedOutput } from './storedFuaPdf';
import { encryptBuffer } from '../middleware/dataEncryption';

jest.mock('../implementation/sequelize/FUAFromVisitPDFImplementation', () => ({
    __esModule: true,
    default: { getOriginalForVisit: jest.fn(), getByIdSequelize: jest.fn() },
}));
jest.mock('./FUAFromVisitService', () => ({
    __esModule: true,
    default: { getByIdOrUUID: jest.fn(), hashSignatureVerification: jest.fn() },
}));
jest.mock('./BaseEntityVersionService', () => ({ __esModule: true, default: {} }));

describe('archived originals', () => {
    const bytes = Buffer.from('%PDF-1.7\nexample\n%%EOF');
    const visit = { id: 5, output: signedOutput(bytes) };
    const original = jest.mocked(FUAFromVisitPDFImplementation.getOriginalForVisit);
    const verify = jest.mocked(FUAFromVisitService.hashSignatureVerification);
    beforeEach(() => {
        jest.replaceProperty(process, 'env', {
            ...process.env, ENCRYPTION_KEY: 'synthetic-archive-only', SECRET_KEY: 'synthetic-signing-only',
        });
        const fileData = Buffer.concat([
            Buffer.from('SIHSALUS-FUA-PDF-1\n', 'ascii'),
            encryptBuffer('synthetic-archive-only', bytes),
        ]);
        const row = { id: 8, FUAFromVisitModelId: 5, fileData, versionTag: signedCopyTag };
        original.mockResolvedValue(row as never);
        jest.mocked(FUAFromVisitPDFImplementation.getByIdSequelize).mockResolvedValue(row as never);
        jest.mocked(FUAFromVisitService.getByIdOrUUID).mockResolvedValue(visit as never);
        verify.mockResolvedValue(true);
    });

    afterEach(() => {
        jest.restoreAllMocks();
        jest.clearAllMocks();
    });

    test('both routes require the same protected copy and its signature', async () => {
        expect(await FUAFromVisitPDFService.getPDF('8')).toEqual(bytes);
        expect(await FUAFromVisitPDFService.getSignedCopy(visit)).toEqual(bytes);
        expect(original).toHaveBeenCalledWith(5);
        expect(verify).toHaveBeenCalledTimes(2);
    });

    test('rejects a different PDF even if its signature would be valid', async () => {
        const other = { ...visit, output: signedOutput(Buffer.from('another visit')) };
        await expect(FUAFromVisitPDFService.getSignedCopy(other)).rejects.toThrow('Cannot verify');
        await expect(FUAFromVisitPDFService.getSignedCopy(visit, 23)).rejects.toThrow('Mismatched');
    });

    test('does not serve an unverified PDF through the archive endpoint', async () => {
        verify.mockResolvedValueOnce(false);
        await expect(FUAFromVisitPDFService.getPDF('8')).rejects.toThrow('Cannot verify');
        delete process.env.SECRET_KEY;
        await expect(FUAFromVisitPDFService.getPDF('8')).rejects.toThrow('Cannot verify');
    });

    test('does not accept plaintext in place of a protected original', async () => {
        original.mockResolvedValueOnce({ id: 8, versionTag: signedCopyTag, fileData: bytes } as never);
        await expect(FUAFromVisitPDFService.getSignedCopy(visit)).rejects.toThrow('Unknown FUA PDF storage format');
    });

    test('a damaged version tag cannot turn a protected copy into a legacy document', async () => {
        jest.mocked(FUAFromVisitPDFImplementation.getByIdSequelize)
            .mockResolvedValueOnce({ id: 8, FUAFromVisitModelId: 5, versionTag: '1.0', fileData: bytes } as never);
        await expect(FUAFromVisitPDFService.getPDF('8')).rejects.toThrow('Mismatched');
    });

    test('reads an old document without signing or updating it', async () => {
        jest.mocked(FUAFromVisitPDFImplementation.getByIdSequelize)
            .mockResolvedValueOnce({ id: 3, FUAFromVisitModelId: 5, versionTag: '1.0', fileData: bytes } as never);
        jest.mocked(FUAFromVisitService.getByIdOrUUID).mockResolvedValueOnce({
            id: 5, output: Buffer.from('Hello, I am stored as a blob!'),
        } as never);
        expect(await FUAFromVisitPDFService.getPDF('3')).toEqual(bytes);
        expect(verify).not.toHaveBeenCalled();
    });
});
