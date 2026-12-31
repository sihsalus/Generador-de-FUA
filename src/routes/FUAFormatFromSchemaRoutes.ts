import express from 'express';
import FUAFormatFromSchemaController from '../controllers/FUAFormatFromSchemaController';
import { upload } from '../middleware/multerMemory';
import { authenticate } from '../middleware/authentication';
import { readOnly } from './recovery';

const FUAFormatFromSchemaRouter = express.Router();
FUAFormatFromSchemaRouter.post('/', authenticate, readOnly);
FUAFormatFromSchemaRouter.put('/:id', authenticate, readOnly);
FUAFormatFromSchemaRouter.delete('/:id', authenticate, readOnly);

// Get FUA Format by Id (Id or UUID)
FUAFormatFromSchemaRouter.get(
    '/:id',
    authenticate,
    FUAFormatFromSchemaController.getById
);

// Read All FUA Formats
FUAFormatFromSchemaRouter.get(
    '/',
    authenticate,
    FUAFormatFromSchemaController.listAll
);

// Render a FUA Format
FUAFormatFromSchemaRouter.post(
    '/:id/render',
    authenticate,
    FUAFormatFromSchemaController.render
);

const uploadPdf = upload.fields([{ name: 'pdf', maxCount: 1 }]);
FUAFormatFromSchemaRouter.post(
  '/check-signature',
  authenticate,
  uploadPdf,
  FUAFormatFromSchemaController.hashSignatureVerificationControllerTemporary
);


export default FUAFormatFromSchemaRouter;
