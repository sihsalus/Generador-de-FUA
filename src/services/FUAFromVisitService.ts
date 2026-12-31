import {z} from "zod";

import { isValidUUIDv4 } from "../utils/utils";
import FUAFromVisitImplementation from "../implementation/sequelize/FUAFromVisitImplementation";
import FUAFormatFromSchemaService from "./FUAFormatFromSchemaService";
import BaseEntityVersionService from "./BaseEntityVersionService";
import BaseEntity from "../modelsTypeScript/BaseEntity";
import { Version_Actions } from "../utils/VersionConstants";
const {PDFDocument} = require ('pdf-lib');
import { computeHmacHex } from "../utils/utils";
import { getBrowser } from "../utils/utils";
import FUAFromVisitPDFService from "./FUAFromVisitPDFService";

import FUAFormat, { FUAFormatInterface } from "../modelsTypeScript/FUAFormat";
import {FUAReference} from "../utils/queueImplementation";

//Instance import 
import fuaQueue from "../utils/queueImplementation";
import { isLegacyOutput, requireArchiveKey, signedOutput } from "./storedFuaPdf";
import { visitMapping } from "../utils/mappingUtils";
import { visitLayoutKeyword } from "../utils/visitPage";

// Schemas
const newFUAFromVisitSchema = z.object({
    // FUA Data, checksum not needed
    payload: z.record(z.string(), z.any()),
    schemaType: z.string(),    
    // Audit Data
    outputType: z.string(),
    FUAFormatFromSchemaId: z.string(),
    createdBy: z.string()
});


class FUAFromVisitService {

    // Creation of FUA Field
    async create(data: {
        // FUAFromVisit Data
        payload: any; 
        schemaType: string;
        outputType: string;
        // FUAFormatFromSchema Identifier
        FUAFormatFromSchemaId: string;
        // Audit Data
        createdBy: string;
    }) {
        
        // Object validation
        const result = newFUAFromVisitSchema.safeParse(data);
        if( !result.success){
            console.error('Error in FUA From Visit Service - create: ZOD validation. \n', result.error);
            const newError = new Error('Error in FUA From Visit Service - create: ZOD validation. ');
            (newError as any).details = result.error;
            throw newError;
        }

        // The stored PDF is verified with this same key. Check it before saving anything.
        const secretKey = process.env.SECRET_KEY;
        if (!secretKey) {
            throw new Error('Error in FUA From Visit Service - create: Missing SECRET_KEY environment variable');
        }

        // Check both keys before creating a visit or a version.
        requireArchiveKey();

        // Check if FUAFormatFromSchema exists
        let auxFUAFormat = null;
        try {
            auxFUAFormat = await FUAFormatFromSchemaService.getByIdOrUUID(data.FUAFormatFromSchemaId);
        }catch(err: any){
            console.error(`Error in FUA From Visit service - create - consultinf Format:  `, err);
            throw new Error(`Error in FUA From Visit service - create- consultinf Format:  ` + (err as Error).message);
        }

        if(auxFUAFormat == null){
            // FUAFromat sent doesnt exist
            const newError = new Error(`Error in FUA From Visit Service - create: FUAFormat identified with ${data.FUAFormatFromSchemaId} doesnt exist. `);
            throw newError;
        }

        const format = FUAFormat.forVisit(auxFUAFormat as FUAFormatInterface);
        const mapping = visitMapping({ payload: data.payload });
        const html = await format.renderHtmlContent(false, mapping);
        const signed = Buffer.from(await this.pdfMetadataHashSignature(await this.generatePdf(html), secretKey, visitLayoutKeyword));
        if (!await this.hashSignatureVerification(signed, secretKey)) {
            throw new Error('Cannot verify the generated FUA PDF');
        }

        return FUAFromVisitImplementation.withTransaction(async transaction => {
            const visit = await FUAFromVisitImplementation.createSequelize({
                payload: JSON.stringify(data.payload),
                schemaType: data.schemaType,
                outputType: data.outputType,
                output: signedOutput(signed),
                FUAFormatFromSchemaId: auxFUAFormat.id,
                createdBy: data.createdBy,
            }, transaction);
            const version = await BaseEntityVersionService.create(
                new BaseEntity(visit.dataValues),
                "FUAFromVisit",
                Version_Actions.CREATE,
                [{ type: "FUAFormatFromSchema", uuid: auxFUAFormat.uuid }],
                transaction,
            );

            await FUAFromVisitPDFService.create({
                name: auxFUAFormat.uuid + '_PDF',
                fileData: signed,
                visitId: visit.dataValues.id,
                visitUuid: visit.uuid,
                versionId: version.id,
                createdBy: data.createdBy,
            }, transaction);

            return { uuid: visit.uuid };
        });
    }

    private async renderVisit(visit: { FUAFormatFromSchemaId: number; payload: string }, layout: 'original' | 'clean') {
        const schema = await FUAFormatFromSchemaService.getByIdOrUUID(String(visit.FUAFormatFromSchemaId));
        const format = layout === 'clean' ? FUAFormat.forVisit(schema) : new FUAFormat(schema);
        return format.renderHtmlContent(false, visitMapping({ payload: JSON.parse(visit.payload) }));
    }

    async getRender(id: string) {
        const visit = await this.getByIdOrUUID(id);
        if (!visit) throw new Error('FUA visit not found');
        if (isLegacyOutput(visit.output)) return this.renderVisit(visit, 'clean');

        // Use only metadata from the verified archive. Never fall back to a
        // reconstructed preview when the signed original is missing or invalid.
        const copy = await FUAFromVisitPDFService.getSignedCopy(visit);
        const pdf = await PDFDocument.load(copy, { updateMetadata: false });
        const clean = pdf.getKeywords()?.split(/\s+/).includes(visitLayoutKeyword);
        return this.renderVisit(visit, clean ? 'clean' : 'original');
    }

    async hashSignatureVerification(pdfBytes : any, secretKey : any) : Promise<Boolean>{
        
        try{
            const pdfDoc = await PDFDocument.load(pdfBytes, { 
                updateMetadata: false
            });
            const signature = pdfDoc.getSubject();
            
            const signaturePrefix = "SIH.SALUS - HASH: ";
            pdfDoc.setSubject(`${signaturePrefix}`);
        
            const pdfBytesNoSignature = await pdfDoc.save();
        
            const hmacHex = computeHmacHex(pdfBytesNoSignature, secretKey);
        
            return signature === `${signaturePrefix}${hmacHex}`;
        } catch(err: unknown){
            console.error('Error in FUA From Visit Service - hashSignatureVerification');
            (err as Error).message =  'Error in FUA From Visit Service - hashSignatureVerification : ' + (err as Error).message;
            throw err; 
        }
    };

    async generatePdf(answer : string){
        // Each PDF opens its own browser. Closing only the page would leave the
        // process running and its temporary profile (about 600 MB) on disk.
        let browser: Awaited<ReturnType<typeof getBrowser>> | undefined;
        try {
            browser = await getBrowser();
            const page = await browser.newPage();
        
            await page.emulateMediaType("print");
        
            // setContent() no longer takes "networkidle0": wait for it separately.
            await page.setContent(answer, { waitUntil: "load" });
            await page.waitForNetworkIdle();

            const useCssPageSize = true;
            const pdfBytes = await page.pdf(
                useCssPageSize
                ? {
                    printBackground: true,
                    preferCSSPageSize: true,           // <-- respecte @page { size: ... }
                    //margin: { top: "0mm", right: "0mm", bottom: "0mm", left: "0mm" },
                    pageRanges: "1-",
                    //scale: 1,
                    }
                : {
                    printBackground: true,
                    preferCSSPageSize: false,
                    //width: "210mm",                    // <-- taille forcée côté Puppeteer
                    //height: "297mm",
                    margin: { top: "0mm", right: "0mm", bottom: "0mm", left: "0mm" },
                    pageRanges: "1-",
                    displayHeaderFooter: false,
                    scale: 1,
                    }
            );
        
            return pdfBytes;
        
        } catch (err: unknown){
            console.error('Error in FUA From Visit Service - generatePDF: ', err);
            (err as Error).message =  'Error in FUA From Visit Service - generatePDF: ' + (err as Error).message;
            throw err;
        } finally {
            await browser?.close();
        }
    };

    async getSignedPdf(id: string): Promise<Uint8Array> {
        const visit = await this.getByIdOrUUID(id);
        if (!visit) throw new Error('FUA visit not found');
        if (!isLegacyOutput(visit.output)) return FUAFromVisitPDFService.getSignedCopy(visit);

        // Older archives may be empty templates. Preserve the existing reprint path
        // using the saved visit, without changing its original PDF.
        const key = process.env.SECRET_KEY;
        if (!key) throw new Error('Missing SECRET_KEY');
        const bytes = await this.generatePdf(await this.renderVisit(visit, 'clean'));
        return this.pdfMetadataHashSignature(bytes, key);
    }

    async pdfMetadataHashSignature(pdfBytes: Uint8Array, secretKey: string, layoutKeyword?: string): Promise<Uint8Array> {
        // we open the doc to standardise 'empty' the metadata Keywords field
        try {
            let pdfDoc = await PDFDocument.load(pdfBytes, { 
            updateMetadata: false
            });
            if (layoutKeyword) {
                const keywords = pdfDoc.getKeywords();
                pdfDoc.setKeywords(keywords ? [keywords, layoutKeyword] : [layoutKeyword]);
            }
            const signaturePrefix = "SIH.SALUS - HASH: ";
            pdfDoc.setSubject(`${signaturePrefix}`);
            const pdfBytesNoSignature = await pdfDoc.save();
            
            const hmacHex = computeHmacHex(pdfBytesNoSignature, secretKey);   

            pdfDoc = await PDFDocument.load(pdfBytesNoSignature, { 
                updateMetadata: false
            });

            pdfDoc.setSubject(`${signaturePrefix}${hmacHex}`);
            
            const pdfBytesSigned = await pdfDoc.save();
            
            return pdfBytesSigned;

        } catch (err: unknown){
            console.error('Error in FUA From Visit Service - pdfMetadataHashSignature: ', err);
            (err as Error).message =  'Error in FUA From Visit Service - pdfMetadataHashSignature: ' + (err as Error).message;
            throw err;
        }        
    }

    // List all FUA Pagesç
    // TODO Pagination
    async listAll(){
        let returnedFUAFields = [];
        try {
            returnedFUAFields = await FUAFromVisitImplementation.listAllSequelize();

        } catch (err: unknown){
            console.error('Error in FUA From Visit Service: ', err);
            (err as Error).message =  'Error in FUA From Visit Service: ' + (err as Error).message;
            throw err;
        }        

        return returnedFUAFields;
    };

    // get FUA From Visit by Id (Id or UUID)
    async getByIdOrUUID (idReceived: string){
        let returnedFUAFromVisit = null;

        // Check if UUID or Id was sent
        let id = null;
        const nuNumber = Number(idReceived);
        if( Number.isInteger(nuNumber) ){
            id = nuNumber;

            try {
                returnedFUAFromVisit = await FUAFromVisitImplementation.getByIdSequelize(id);

            } catch (err: unknown){
                console.error('Error in FUA From Visit Service - getByIdOrUUID: ', err);
                (err as Error).message =  'Error in FUA From Visit Service - getByIdOrUUID: ' + (err as Error).message;
                throw err;
            }     
        }else{
            // Get id by UUID

            //Validate UUID Format        
            if (!isValidUUIDv4(idReceived) ) {
                console.error('Error in FUA From Visit: Invalid UUID format. ');
                throw new Error("Error in FUA From Visit: Invalid UUID format. ");
            }
            try {
                returnedFUAFromVisit = await FUAFromVisitImplementation.getByUUIDSequelize(idReceived);
            } catch (err: unknown){
                console.error('Error in FUA From Visit Service: ', err);
                (err as Error).message =  'Error in FUA From Visit Service: ' + (err as Error).message;
                throw err;
            }            
        }      
            
        // If nothing was found, it will return a null
        return returnedFUAFromVisit;
    };

    async addFUAinQueue(UUID : any, visitUUID : any) : Promise<void> {
        try{
            const fuaReference = new FUAReference(UUID, visitUUID);
            fuaQueue.enqueue(fuaReference);
        } catch(err: any){
            console.error('Error in FUA From Visit Service - addFUAinQueue: ', err);
            (err as Error).message =  'Error in FUA From Visit Service - addFUAinQueue: ' + (err as Error).message;
            throw err;
        };
    }

    async removeFUAfromQueue(UUID : any) : Promise<FUAReference> {
        try{
            return fuaQueue.dequeue(UUID);
        } catch(err: any){
            console.error('Error in FUA From Visit Service - removeFUAfromQueue: ', err);
            (err as Error).message =  'Error in FUA From Visit Service - removeFUAfromQueue: ' + (err as Error).message;
            throw err;
        };
    }

};

export default new FUAFromVisitService();
