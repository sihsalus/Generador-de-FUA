import { protectStoredPdf, isLegacyOutput, readStoredPdf, signedCopyTag, signedOutput } from './storedFuaPdf';
import BaseEntity from "../modelsTypeScript/BaseEntity";

import FUAFromVisitPDFImplementation from "../implementation/sequelize/FUAFromVisitPDFImplementation";
import BaseEntityVersionService from "./BaseEntityVersionService";
import { Version_Actions } from "../utils/VersionConstants";
import FUAFromVisitService from "./FUAFromVisitService";
import { isValidUUIDv4 } from "../utils/utils";
import type { Transaction } from "sequelize";

class FUAFromVisitPDFService {
    // Only the visit creator calls this method. Use its freshly inserted parent
    // and version rather than querying the uncommitted rows on another connection.
    async create(data: {
        name: string;
        fileData: Buffer;
        visitId: number;
        visitUuid: string;
        versionId: number;
        createdBy: string;
    }, transaction: Transaction) {
        const pdf = await FUAFromVisitPDFImplementation.createSequelize({
            name: data.name,
            fileData: protectStoredPdf(data.fileData),
            versionTag: signedCopyTag,
            versionCounter: 1,
            FUAFromVisitModelId: data.visitId,
            BaseEntityVersionModelId: data.versionId,
            createdBy: data.createdBy,
        }, transaction);

        await BaseEntityVersionService.create(
            new BaseEntity(pdf.dataValues),
            "FUAFromVisitPDF",
            Version_Actions.CREATE,
            [{ type: "FUAFromVisit", uuid: data.visitUuid }],
            transaction,
        );
        return { uuid: pdf.uuid };
    }

    async getByIdOrUUID (idReceived: string){
        let returnedFUAFromVisitPDF = null;

        let id = null;
        const nuNumber = Number(idReceived);
        if (Number.isInteger(nuNumber)){
            id = nuNumber;

            try{
                returnedFUAFromVisitPDF = await FUAFromVisitPDFImplementation.getByIdSequelize(id);

            } catch (err: unknown){
                console.error('Error in FUA From Visit PDF Service - getByIdOrUUID: ', err);
                (err as Error).message =  'Error in FUA From Visit PDF Service - getByIdOrUUID: ' + (err as Error).message;
                throw err;
            }
        }else{
            if (!isValidUUIDv4(idReceived)){
                console.error('Error in FUA From Visit PDF: Invalid UUID format. ');
                throw new Error("Error in FUA From Visit PDF: Invalid UUID format. ");
            }
            try{
                returnedFUAFromVisitPDF = await FUAFromVisitPDFImplementation.getByUUIDSequelize(idReceived);
            } catch (err: unknown){
                console.error('Error in FUA From Visit PDF Service: ', err);
                (err as Error).message =  'Error in FUA From Visit PDF Service: ' + (err as Error).message;
                throw err;
            }  
        }
        // If nothing was found, it will return a null
        return returnedFUAFromVisitPDF;

    }

    async listAll(){
        let returnedFUAFromVisitPDFs = [];
        try{
            returnedFUAFromVisitPDFs = await FUAFromVisitPDFImplementation.listAllSequelize();

        } catch (err: unknown){
            console.error('Error in FUA From Visit PDF Service: ', err);
            (err as Error).message =  'Error in FUA From Visit PDF Service: ' + (err as Error).message;
            throw err;
        } 
        return returnedFUAFromVisitPDFs;
    };

    

    async getSignedCopy(visit: { id: number; output: Buffer }, expectedId?: number): Promise<Buffer> {
        const copy = await FUAFromVisitPDFImplementation.getOriginalForVisit(visit.id);
        if (copy.versionTag !== signedCopyTag || (expectedId !== undefined && copy.id !== expectedId)) {
            throw new Error('Mismatched FUA PDF reference');
        }
        const bytes = readStoredPdf(copy.fileData, true);
        const key = process.env.SECRET_KEY;
        if (!key || !signedOutput(bytes).equals(visit.output)
            || !await FUAFromVisitService.hashSignatureVerification(bytes, key)) {
            throw new Error('Cannot verify the archived FUA PDF');
        }
        return bytes;
    }

    async getPDF(id: string) {
        const copy = await this.getByIdOrUUID(id);
        if (!copy) throw new Error('FUA PDF not found');
        const visit = await FUAFromVisitService.getByIdOrUUID(String(copy.FUAFromVisitModelId));
        if (!visit) throw new Error('FUA visit not found');
        if (copy.versionTag !== signedCopyTag) {
            // Never treat a damaged tag as permission to bypass a new visit's original.
            if (!isLegacyOutput(visit.output)) throw new Error('Mismatched FUA PDF reference');
            return readStoredPdf(copy.fileData);
        }
        return this.getSignedCopy(visit, copy.id);
    }
}

export default new FUAFromVisitPDFService();