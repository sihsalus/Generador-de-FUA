import {z} from "zod";
import { isLegacyOutput } from "./storedFuaPdf";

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

        // Send data to create  
        let returnedFUA = null;

        // TODO: update with a new fucntion in case of the putputType sent
        // Auxiliar file
        // Example: save a blob
        const buffer = Buffer.from('Hello, I am stored as a blob!');

        try {
            //Payload validation
            //const aux = JSON.parse(data.payload);

            returnedFUA = await FUAFromVisitImplementation.createSequelize({
                payload: JSON.stringify(data.payload),
                schemaType: data.schemaType,
                outputType: data.outputType,
                output: buffer,
                FUAFormatFromSchemaId: auxFUAFormat.id,
                // Audit Data
                createdBy: data.createdBy,
            });
        } catch (err: unknown){
            console.error(`Error in FUA From Visit service - create:  `, err);
            throw new Error(`Error in FUA From Visit service - create:  ` + (err as Error).message);
        }

        // Insert version
        let newVersion = null;
        try{
                newVersion = await BaseEntityVersionService.create(
                new BaseEntity(returnedFUA.dataValues),
                "FUAFromVisit",
                Version_Actions.CREATE,
                [ {
                    type: "FUAFormatFromSchema",
                    uuid: auxFUAFormat.uuid
                } ]
            );
        }catch(error: any){
            (error as Error).message =  'Error in FUA From Visit Service:  ' + (error as Error).message;
            throw error;
        }

        // Insert FUAFromVisitPDF
        
        // Get the html preview of the FUAFRomVisit:
        // - FUAFormatFromSchema (Foreign Key)
        // Call FUAFromSchemaService and get the html preview
        // - Mapping // TODO
        // - Payload // TODO

        // Get the htmlPreview as a string using (FUAFormatFomSchema + Mapping + Payload)
        // Use the htmlPreview to generate the PDF bytes this.generatePDF(htmlPreview)
        
        //let auxFormat = await FUAFormatFromSchemaService.getByIdOrUUID(data.FUAFormatFromSchemaId);

        try{
            const aux = new FUAFormat(auxFUAFormat as FUAFormatInterface);
            const htmlPreview : string = await aux.renderHtmlContent(false);
            const auxPDF_Uint8Array = await this.generatePdf(htmlPreview); // Need the pdf byte stream
            const auxPDF_Uint8ArraySigned = await this.pdfMetadataHashSignature(auxPDF_Uint8Array, secretKey);
            const auxPDFBuffer = Buffer.from(auxPDF_Uint8ArraySigned);

            console.log(returnedFUA.dataValues.id);
            let auxFUAFromVisitPDF = await FUAFromVisitPDFService.create({
                // TODO set name mechanism
                name: ( auxFUAFormat.uuid.toString()+'_PDF' ),
                fileData: (auxPDFBuffer as Buffer),
                versionTag: "1.0",
                versionCounter: 1,
                FUAFromVisitModelId: returnedFUA.dataValues.id,
                BaseEntityVersionModelId: newVersion.uuid,
                createdBy: data.createdBy
            });            
        } catch (err: unknown){
            console.error(`Error in FUA From Visit service - create:  `, err);
            throw new Error(`Error in FUA From Visit service - create:  ` + (err as Error).message);
        }

        return {
            uuid: returnedFUA.uuid
        };
    };
    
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

    async pdfMetadataHashSignature(pdfBytes : any, secretKey : any) : Promise<Uint8Array> {
        // we open the doc to standardise 'empty' the metadata Keywords field
        try {
            let pdfDoc = await PDFDocument.load(pdfBytes, { 
            updateMetadata: false
            });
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
