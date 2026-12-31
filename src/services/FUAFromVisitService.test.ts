import { afterEach, beforeEach, describe, expect, jest, test } from '@jest/globals';
import { PDFDocument } from 'pdf-lib';
import { readFileSync } from 'node:fs';
import { parse } from 'jsonc-parser';

jest.mock('../implementation/sequelize/FUAFromVisitImplementation', () => ({
    __esModule: true,
    default: { createSequelize: jest.fn() },
}));
jest.mock('./FUAFormatFromSchemaService', () => ({ __esModule: true, default: { getByIdOrUUID: jest.fn() } }));
jest.mock('./BaseEntityVersionService', () => ({ __esModule: true, default: { create: jest.fn() } }));
jest.mock('./FUAFromVisitPDFService', () => ({ __esModule: true, default: { create: jest.fn() } }));
jest.mock('../modelsTypeScript/BaseEntity', () => ({ __esModule: true, default: class {} }));
jest.mock('../utils/queueImplementation', () => ({ __esModule: true, default: {} }));

import FUAFromVisitImplementation from '../implementation/sequelize/FUAFromVisitImplementation';
import BaseEntityVersionService from './BaseEntityVersionService';
import FUAFormatFromSchemaService from './FUAFormatFromSchemaService';
import FUAFromVisitPDFService from './FUAFromVisitPDFService';
import FUAFormat from '../modelsTypeScript/FUAFormat';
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
        jest.mocked(BaseEntityVersionService.create).mockResolvedValue({ uuid: 'version' } as never);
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

    test('keeps other fields empty in the archive and isolates successive visits', async () => {
        const patient = { identifiers: [{ display: 'DNI = 00112233' }] };
        await FUAFromVisitService.create({ ...visit, payload: { patient } });
        await FUAFromVisitService.create(visit);
        const ambiguous = { identifiers: [{ display: 'DNI = 00112233' }, { display: 'DNI = 00223344' }] };
        await FUAFromVisitService.create({ ...visit, payload: { patient: ambiguous } });
        const [[first], [next], [conflict]] = jest.mocked(FUAFromVisitService.generatePdf).mock.calls;
        expect(first.includes('00112233')).toBe(true);
        expect(first.includes('7-00112233')).toBe(false);
        const blank = await new FUAFormat(parse(actualTemplate)).renderHtmlContent(false);
        expect(next === blank).toBe(true);
        expect(conflict === blank).toBe(true);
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
