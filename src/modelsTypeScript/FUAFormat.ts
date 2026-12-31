
import BaseFieldFormEntity, { BaseFieldFormEntityInterface } from "./BaseFieldFormEntity";
import FUAPage, { FUAPageInterface } from "./FUAPage";
import { any, z } from "zod";
import { FUAPageSchema } from "./FUAPage";
import FUARenderingUtils from "../utils/FUARendering";
import { visitPage } from '../utils/visitPage';
import { parse, printParseErrorCode } from "jsonc-parser";



export interface FUAFormatInterface extends BaseFieldFormEntityInterface{
    name: string;
    pages?: Array<FUAPage>;
    content?: string; // Only from DB
};

export const FUAFormatSchema = z.object({
    name: z.string(),
    pages: z.array(z.any()).optional(),
    content: z.string().optional(), // Only from DB
});


class FUAFormat extends BaseFieldFormEntity {
    name: string;
    pages: Array<FUAPage>;


    static forVisit(template: FUAFormatInterface): FUAFormat {
        return new FUAFormat(template, { visit: true });
    }

    constructor(aux: FUAFormatInterface, options?: { visit: boolean }) {
        const result = FUAFormatSchema.safeParse(aux);
        if (!result.success) {
            const newError = new Error('Error in FUA Format (object) - Invalid FUAFormatInterface - constructor');
            (newError as any).details = result.error;
            throw newError;
        }
        super(aux);
        this.name = aux.name;
        const pages = aux.content !== undefined ? parse(aux.content ?? '').pages : aux.pages;
        this.pages = [];
        if (pages) {
            pages.forEach((page: FUAPageInterface, index: number) => {
                try {
                    const auxNewpage = new FUAPage(options?.visit ? visitPage(page) : page, index);
                    this.pages.push(auxNewpage);
                }catch(error: unknown){
                    console.error(`Error in FUAFormat constructor (page: ${index}) - creatingPages: `, error);
                    (error as Error).message =  `Error in FUAFormat constructor (page: ${index}) - creatingPages: ` + (error as Error).message;
                    throw error;
                }                
            })         
        }
    }


    // From FUAFORMAT from json.c
    /*
    id, uuid, etc
    */

    // From FUAFORMAT from DB
    /*
        id, uuid, etc already exists, some of the information of the objext is in content as string
        for example, pages are in string form in content
    */

    

    get getName() { return this.name; }
    set setName(value: string) { this.name = value; }

    get getPages() { return this.pages; }
    set setPages(value: Array<FUAPage>) { this.pages = value; }

    public async renderHtmlContent(printMode : boolean, mapping?: any, printReference? : boolean ) : Promise<string> {
        try{
            const content =  await FUARenderingUtils.renderFUAFormatFromSchema(this, printMode, mapping, printReference);
            return content;
        }catch(err : any){
            console.error(err);
            throw err;
        }
    } 
}

export default FUAFormat;