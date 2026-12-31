import { afterEach, beforeEach, describe, expect, jest, test } from '@jest/globals';
import { PDFDocument } from 'pdf-lib';
import { readFileSync } from 'node:fs';
import { signedOutput } from './storedFuaPdf';

jest.mock('../implementation/sequelize/FUAFromVisitImplementation', () => ({
    __esModule: true,
    default: {
        createSequelize: jest.fn(),
        getByIdSequelize: jest.fn(),
        withTransaction: (write: (tx: unknown) => unknown) => write({}),
    },
}));
jest.mock('./FUAFormatFromSchemaService', () => ({ __esModule: true, default: { getByIdOrUUID: jest.fn() } }));
jest.mock('./BaseEntityVersionService', () => ({ __esModule: true, default: { create: jest.fn() } }));
jest.mock('./FUAFromVisitPDFService', () => ({ __esModule: true, default: { create: jest.fn(), getSignedCopy: jest.fn() } }));
jest.mock('../modelsTypeScript/BaseEntity', () => ({ __esModule: true, default: class {} }));
jest.mock('../utils/queueImplementation', () => ({ __esModule: true, default: {} }));

import FUAFromVisitImplementation from '../implementation/sequelize/FUAFromVisitImplementation';
import BaseEntityVersionService from './BaseEntityVersionService';
import FUAFormatFromSchemaService from './FUAFormatFromSchemaService';
import FUAFromVisitPDFService from './FUAFromVisitPDFService';
import FUAFromVisitService from './FUAFromVisitService';

const actualTemplate = readFileSync('src/utils/FUA_Schema_Examples/FUA_1.0.jsonc', 'utf8');
const testKey = 'synthetic-signing-only';
const visit = {
    payload: {},
    schemaType: 'test',
    outputType: 'pdf',
    FUAFormatFromSchemaId: 'format',
    createdBy: 'tester',
};

describe('signature of the stored FUA', () => {
    beforeEach(async () => {
        jest.replaceProperty(process, 'env', { ...process.env, SECRET_KEY: testKey, ENCRYPTION_KEY: "synthetic-archive-only" });
        jest.spyOn(console, 'log').mockImplementation(() => {});
        jest.mocked(FUAFormatFromSchemaService.getByIdOrUUID).mockResolvedValue({
            id: 1, uuid: 'format', name: 'FUA', codeName: 'FUA test', versionTag: '1.0', content: actualTemplate,
        } as never);
        jest.mocked(FUAFromVisitImplementation.createSequelize).mockResolvedValue({
            uuid: 'fua',
            dataValues: { id: 1 },
        } as never);
        jest.mocked(BaseEntityVersionService.create).mockResolvedValue({ uuid: 'version', id: 17 });
        const document = await PDFDocument.create();
        document.addPage();
        jest.spyOn(FUAFromVisitService, 'generatePdf').mockResolvedValue(await document.save());
    });

    afterEach(() => {
        jest.restoreAllMocks();
        jest.clearAllMocks();
    });

    test('is accepted by the service that verifies it, and only with the server key', async () => {
        await FUAFromVisitService.create(visit);

        const stored = jest.mocked(FUAFromVisitPDFService.create).mock.calls[0][0] as { fileData: Buffer };
        expect(await FUAFromVisitService.hashSignatureVerification(stored.fileData, testKey)).toBe(true);
        expect(await FUAFromVisitService.hashSignatureVerification(stored.fileData, 'evan')).toBe(false);
    });

    test('puts the visit identity into the archived copy before signing it', async () => {
        const patient = {
            identifiers: [
                { identifierType: { name: 'DNI' }, identifier: '00000123' },
                { identifierType: { name: 'N° Historia Clínica' }, identifier: 'QA-321' },
            ],
            person: { preferredName: {
                givenName: 'Inés <QA>', middleName: 'Luz', familyName: 'Muñoz', familyName2: 'Prueba',
            } },
        };
        await FUAFromVisitService.create({ ...visit, payload: { patient } });
        const [html] = jest.mocked(FUAFromVisitService.generatePdf).mock.calls[0];
        for (const value of ['00000123', 'QA-321', 'Inés &lt;QA&gt;', 'Luz', 'Muñoz', 'Prueba']) {
            expect(html.includes(value)).toBe(true);
        }
        expect(html.includes('7-00000123')).toBe(false);
        expect(html.includes('HOSPITAL II-1 SANTA CLOTILDE')).toBe(false);
        expect(FUAFromVisitPDFService.create).toHaveBeenCalledTimes(1);
    });

    test('leaves missing and conflicting identifiers blank, without copying the previous visit', async () => {
        const patient = { identifiers: [{ display: 'DNI = 00112233' }] };
        await FUAFromVisitService.create({ ...visit, payload: { patient } });
        await FUAFromVisitService.create(visit);
        const ambiguous = { identifiers: [{ display: 'DNI = 00112233' }, { display: 'DNI = 00223344' }] };
        await FUAFromVisitService.create({ ...visit, payload: { patient: ambiguous } });
        const [[first], [next], [conflict]] = jest.mocked(FUAFromVisitService.generatePdf).mock.calls;
        expect(first.includes('00112233')).toBe(true);
        expect(first.includes('7-00112233')).toBe(false);
        expect(conflict === next).toBe(true);
        for (const value of ['00112233', '00223344', '###', '???', 'SANTA CLOTILDE']) {
            expect(next.includes(value)).toBe(false);
        }
    });

    test('uses the full visit, signs once and serves the exact copy after creation', async () => {
        const sign = jest.spyOn(FUAFromVisitService, 'pdfMetadataHashSignature');
        await FUAFromVisitService.create({ ...visit, payload: {
            patient: { identifiers: [{ display: 'DNI = 00112233' }] },
            sisInsuranceNumber: '071-2-00112233',
            visitType: { name: 'Emergencia' },
        } });
        const [html] = jest.mocked(FUAFromVisitService.generatePdf).mock.calls[0];
        expect(html.includes('2-00112233')).toBe(true);
        const lines = (html.match(/<tr\b[^>]*>[\s\S]*?<\/tr>/g) ?? []).map(row => row
            .replace(/<style[^>]*>[\s\S]*?<\/style>/g, '').replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim());
        expect(lines).toContain('EMERGENCIA X');
        expect(lines).toContain('INTRAMURAL X');
        expect(lines).not.toContain('AMBULATORIA X');
        const [saved, transaction] = jest.mocked(FUAFromVisitImplementation.createSequelize).mock.calls[0];
        const [copy, pdfTransaction] = jest.mocked(FUAFromVisitPDFService.create).mock.calls[0];
        expect(transaction).toBeDefined();
        expect(pdfTransaction).toBe(transaction);
        expect(jest.mocked(BaseEntityVersionService.create).mock.calls[0][4]).toBe(transaction);
        expect(copy).toMatchObject({ visitId: 1, versionId: 17, visitUuid: 'fua' });
        expect(saved.output).toEqual(signedOutput(copy.fileData));
        jest.mocked(FUAFromVisitImplementation.getByIdSequelize).mockResolvedValue({ ...saved, id: 1 } as never);
        jest.mocked(FUAFromVisitPDFService.getSignedCopy).mockResolvedValue(copy.fileData);
        expect(await FUAFromVisitService.getSignedPdf('1')).toEqual(copy.fileData);
        const preview = await FUAFromVisitService.getRender('1');
        expect(preview.includes('AEROCAMARA DE PLASTICO ADULTO')).toBe(false);
        expect(preview.includes('2-00112233')).toBe(true);
        expect(await FUAFromVisitService.hashSignatureVerification(copy.fileData, testKey)).toBe(true);
        expect(FUAFromVisitService.generatePdf).toHaveBeenCalledTimes(1);
        expect(sign).toHaveBeenCalledTimes(1);
    });

    test('reopens an earlier protected PDF with its original back, ignoring hints in the visit', async () => {
        const doc = await PDFDocument.create();
        doc.addPage();
        doc.setKeywords(['sihsalus-fua-reverso-v20']);
        const older = Buffer.from(await FUAFromVisitService.pdfMetadataHashSignature(await doc.save(), testKey));
        const saved = Buffer.from(older);
        jest.mocked(FUAFromVisitImplementation.getByIdSequelize).mockResolvedValue({
            id: 7, output: signedOutput(older), FUAFormatFromSchemaId: 1,
            payload: JSON.stringify({ layout: 'sihsalus-fua-reverso-v2' }),
        } as never);
        jest.mocked(FUAFromVisitPDFService.getSignedCopy).mockResolvedValue(older);
        const html = await FUAFromVisitService.getRender('7');
        expect(html.split('AEROCAMARA DE PLASTICO ADULTO')).toHaveLength(92);
        expect(older).toEqual(saved);
        expect(FUAFromVisitService.generatePdf).not.toHaveBeenCalled();
    });

    test('does not show a reconstructed preview if the protected copy fails verification', async () => {
        jest.mocked(FUAFromVisitImplementation.getByIdSequelize).mockResolvedValue({
            id: 9, output: signedOutput(Buffer.from('synthetic')),
        } as never);
        jest.mocked(FUAFromVisitPDFService.getSignedCopy).mockRejectedValueOnce(new Error('invalid archive'));
        await expect(FUAFromVisitService.getRender('9')).rejects.toThrow('invalid archive');
        expect(FUAFormatFromSchemaService.getByIdOrUUID).not.toHaveBeenCalled();
        expect(FUAFromVisitService.generatePdf).not.toHaveBeenCalled();
    });

    test('never regenerates a missing or unverified copy as an original', async () => {
        const output = signedOutput(Buffer.from('synthetic'));
        jest.mocked(FUAFromVisitImplementation.getByIdSequelize).mockResolvedValue({ id: 11, output } as never);
        jest.mocked(FUAFromVisitPDFService.getSignedCopy).mockRejectedValueOnce(new Error('missing'));
        await expect(FUAFromVisitService.getSignedPdf('11')).rejects.toThrow('missing');
        expect(FUAFromVisitService.generatePdf).not.toHaveBeenCalled();
    });

    test('reprints a legacy visit without modifying the original', async () => {
        jest.mocked(FUAFromVisitImplementation.getByIdSequelize).mockResolvedValue({
            id: 11, output: Buffer.from('Hello, I am stored as a blob!'), FUAFormatFromSchemaId: 1,
            payload: JSON.stringify({ patient: { identifiers: [{ display: 'DNI = 00112233' }] } }),
        } as never);
        const pdf = await FUAFromVisitService.getSignedPdf('11');
        expect(await FUAFromVisitService.hashSignatureVerification(pdf, testKey)).toBe(true);
        expect(jest.mocked(FUAFromVisitService.generatePdf).mock.calls[0][0].includes('00112233')).toBe(true);
        expect(FUAFromVisitPDFService.getSignedCopy).not.toHaveBeenCalled();
        expect(FUAFromVisitPDFService.create).not.toHaveBeenCalled();
    });

    test('a rendering failure or an invalid signature cannot leave a visit', async () => {
        jest.mocked(FUAFromVisitService.generatePdf).mockRejectedValueOnce(new Error('no renderer'));
        await expect(FUAFromVisitService.create(visit)).rejects.toThrow('no renderer');
        jest.spyOn(FUAFromVisitService, 'hashSignatureVerification').mockResolvedValueOnce(false);
        await expect(FUAFromVisitService.create(visit)).rejects.toThrow('Cannot verify');
        expect(FUAFromVisitImplementation.createSequelize).not.toHaveBeenCalled();
    });

    test('does not create a visit when the PDF cannot be protected', async () => {
        delete process.env.ENCRYPTION_KEY;
        await expect(FUAFromVisitService.create(visit)).rejects.toThrow('ENCRYPTION_KEY');
        expect(FUAFromVisitImplementation.createSequelize).not.toHaveBeenCalled();
        expect(FUAFromVisitPDFService.create).not.toHaveBeenCalled();
    });

    test('saves nothing when the server has no key', async () => {
        delete process.env.SECRET_KEY;

        await expect(FUAFromVisitService.create(visit)).rejects.toThrow('Missing SECRET_KEY');
        expect(FUAFromVisitImplementation.createSequelize).not.toHaveBeenCalled();
    });
});
