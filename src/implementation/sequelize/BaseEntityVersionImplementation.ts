import FUAFormatFromSchemaModel from '../../modelsSequelize/FUAFormatFromSchemaModel';
import { inspect } from "util";
import { BaseEntityInterface } from '../../modelsTypeScript/BaseEntity';
import BaseEntityModel from '../../modelsSequelize/BaseEntityModel';
import { BaseEntityVersion_MiddleTableModel, BaseEntityVersionModel } from '../../modelsSequelize';
import type { Transaction } from 'sequelize';
import { transactionInst } from '../../middleware/globalTransaction';

export type relatedEntity = {
    type: string;
    uuid: string;
}

interface BaseEntityVersionInterface extends BaseEntityInterface{
    // Attributes
    uuidEntity: string;
    versionCounter: number;
    type: string;
    hash: string;
    action: string;
    content: string;
    relatedEntities?: Array<relatedEntity>; 
};

/*
relatedObjects: [
    { "FUAFormat" , uuid }, -> version
    { "FUAMapping", uuid }  -> version

]

*/

class BaseEntityVersionImplementation {
    
    async createSequelize(data: BaseEntityVersionInterface, transaction?: Transaction)
    {
        // Check last version number
        let lastVersions : any;
        try {
            lastVersions = await BaseEntityVersionModel.findAndCountAll({
                transaction,
                where: {
                    uuidEntity: data.uuidEntity,
                    type: data.type,
                    active: true,
                },
            });
            lastVersions = lastVersions.count + 1;
        }catch(err : any){
            (err as Error).message =  'Error in BaseEntityVersion Sequelize Implementation: Couldnt create BaseEntityVersion in database using Sequelize: Not able to find the current last version entity in the table' + (err as Error).message;
            const line = inspect(err, { depth: 100, colors: false });
            err.details = line.replace(/^/gm, '\t');     
            throw err;
        }
        // Check for related objects
        let relatedObjectsIds = Array<number>();
        if(data.relatedEntities !== undefined){
            for(let auxRelEnt of data.relatedEntities){
                // Check for version uuid
                let auxResult = null;
                try{
                    auxResult = await BaseEntityVersionModel.findOne({
                        transaction,
                        where: {
                            uuidEntity: auxRelEnt.uuid,
                            type: auxRelEnt.type
                        }
                    });
                    if (auxResult) relatedObjectsIds.push(auxResult.id);
                    else{
                        let auxError = new Error('BaseEntityVersion Sequelize Implementation: Couldnt create BaseEntityVersion in database using Sequelize: AuxRessult is undefined, one/some related object are missing in the table');
                        throw auxError;
                    }
                }catch(err : any){
                    (err as Error).message =  'Error in BaseEntityVersion Sequelize Implementation: Couldnt create BaseEntityVersion in database using Sequelize: ' + (err as Error).message;
                    const line = inspect(err, { depth: 100, colors: false });
                    err.details = line.replace(/^/gm, '\t');     
                    throw err;
                }
            }
        };

        // Insert new version using sequelize
        let newVersion = null;
        data.versionCounter = lastVersions;
        try {
            newVersion = await BaseEntityVersionModel.create(data, {transaction: transaction ?? transactionInst.transaction});
        } catch (err: any){
            (err as Error).message =  'Error in BaseEntityVersion Sequelize Implementation: Couldnt create BaseEntityVersion in database using Sequelize: ' + (err as Error).message;
            const line = inspect(err, { depth: 100, colors: false });
            err.details = line.replace(/^/gm, '\t');     
            throw err;
        }        

        // Insert related entities
        for( let auxRelEnt of relatedObjectsIds){
            let newMiddleTableEntry = null;
            try{
                newMiddleTableEntry = await BaseEntityVersion_MiddleTableModel.create({
                    mainEntity: newVersion.id,
                    relatedEntity: auxRelEnt,
                }, 
                {transaction: transaction ?? transactionInst.transaction}
            );
            }catch(err : any){
                (err as Error).message =  'Error in BaseEntityVersion Sequelize Implementation: Couldnt create BaseEntityVersion in database using Sequelize: ' + (err as Error).message;
                const line = inspect(err, { depth: 100, colors: false });
                err.details = line.replace(/^/gm, '\t');     
                throw err;
            }
        } 

        return newVersion;
    };

    // List BaseEntityVersions
    // TODO: Pending to paginate results
    async listAllSequelize( ) {
        let returnedObjects = [];
        try {
            returnedObjects = await BaseEntityVersionModel.findAll({
                where: {
                    active: true,
                }
            });

        } catch (err: any){
            (err as Error).message =  'Error in BaseEntityVersion Sequelize Implementation: Couldnt list all BaseEntityVersions in database using Sequelize. ' + (err as Error).message;
            const line = inspect(err, { depth: 100, colors: false });
            err.details = line.replace(/^/gm, '\t');     
            throw err;
        }        

        return returnedObjects;
    };

    // Get FUA Format Id by UUID
    async getByUUIDSequelize(uuidReceived: string, type: string){
        let returnFUAFormat = null;
        try {
            returnFUAFormat = await BaseEntityVersionModel.findOne({
                where: {
                    uuid: uuidReceived,
                    type: type,
                    active: true,
                }
            });

        } catch (err: any){
            (err as Error).message =  `Error in FUA Format From Schema Implementation: Couldnt retrieve FUA Format From Schema identified by UUID '${uuidReceived}' . ` + (err as Error).message;
            const line = inspect(err, { depth: 100, colors: false });
            err.details = line.replace(/^/gm, '\t'); 
            throw err;
        }        

        return returnFUAFormat;
    };

    // Get FUA Format by id 
    async getByIdSequelize(idReceived: number, type: string ) {

        let returnedFUAFormat = null;
        try {
            returnedFUAFormat = await BaseEntityVersionModel.findOne({
                where: {
                    id: idReceived,
                    type: type,
                    active: true,
                },
                raw: true, // Return raw data
            });


        } catch (err: any){
            (err as Error).message =  `Error in FUA Format From Schema Sequelize Implementation: Couldnt retrieve FUA Format From Schema identified by Id "${idReceived}" . ` + (err as Error).message;
            const line = inspect(err, { depth: 100, colors: false });
            err.details = line.replace(/^/gm, '\t'); 
            throw err;
        }
     

        return returnedFUAFormat;
    };
    
    async getVersionsByUUID(data: {
        uuid: string;
        type: string;
    }){
        let returnedObjects = [];
        try {
            returnedObjects = await BaseEntityVersionModel.findAll({
                where: {
                    uuidEntity: data.uuid,
                    type: data.type
                }
            });

        } catch (err: any){
            (err as Error).message =  'Error in BaseEntityVersion Sequelize Implementation: Couldnt list all BaseEntityVersions in database using Sequelize. ' + (err as Error).message;
            const line = inspect(err, { depth: 100, colors: false });
            err.details = line.replace(/^/gm, '\t');     
            throw err;
        }        

        return returnedObjects;
    }

};

export default new BaseEntityVersionImplementation();
