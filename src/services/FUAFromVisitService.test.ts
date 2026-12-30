import { afterEach, beforeEach, describe, expect, jest, test } from '@jest/globals';
import { PDFDocument } from 'pdf-lib';

jest.mock('../implementation/sequelize/FUAFromVisitImplementation', () => ({
    __esModule: true,
    default: { createSequelize: jest.fn() },
}));
jest.mock('./FUAFormatFromSchemaService', () => ({ __esModule: true, default: { getByIdOrUUID: jest.fn() } }));
jest.mock('./BaseEntityVersionService', () => ({ __esModule: true, default: { create: jest.fn() } }));
jest.mock('./FUAFromVisitPDFService', () => ({ __esModule: true, default: { create: jest.fn() } }));
jest.mock('../modelsTypeScript/BaseEntity', () => ({ __esModule: true, default: class {} }));
jest.mock('../modelsTypeScript/FUAFormat', () => ({
    __esModule: true,
    default: class {
        async renderHtmlContent() { return '<p>FUA</p>'; }
    },
}));
jest.mock('../utils/queueImplementation', () => ({ __esModule: true, default: {} }));

import FUAFromVisitImplementation from '../implementation/sequelize/FUAFromVisitImplementation';
import BaseEntityVersionService from './BaseEntityVersionService';
import FUAFormatFromSchemaService from './FUAFormatFromSchemaService';
import FUAFromVisitPDFService from './FUAFromVisitPDFService';
import FUAFromVisitService from './FUAFromVisitService';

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
        jest.replaceProperty(process, 'env', { ...process.env, SECRET_KEY: testKey });
        jest.spyOn(console, 'log').mockImplementation(() => {});
        jest.mocked(FUAFormatFromSchemaService.getByIdOrUUID).mockResolvedValue({ id: 1, uuid: 'format' } as never);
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

    test('saves nothing when the server has no key', async () => {
        delete process.env.SECRET_KEY;

        await expect(FUAFromVisitService.create(visit)).rejects.toThrow('Missing SECRET_KEY');
        expect(FUAFromVisitImplementation.createSequelize).not.toHaveBeenCalled();
    });
});
