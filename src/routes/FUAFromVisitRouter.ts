import express from 'express';

// Importing Controller
import FUAFromVisitController from '../controllers/FUAFromVisitController';
import { upload } from '../middleware/multerMemory';
import { authenticate } from '../middleware/authentication';

// Creating router
const FUAFromVisitRouter = express.Router();
FUAFromVisitRouter.use(authenticate);

// Create a FUA from a visit
FUAFromVisitRouter.post('/', FUAFromVisitController.create);

// Get FUA Format by Id (Id or UUID)
FUAFromVisitRouter.get('/:id', FUAFromVisitController.getById);

FUAFromVisitRouter.get('/:id/addFUAinQueueFromDatabase', FUAFromVisitController.addFUAinQueueFromDatabase);

// Get All FUA Formats
FUAFromVisitRouter.get('/',
  FUAFromVisitController.listAll);

FUAFromVisitRouter.post(
  '/:id/render',
  FUAFromVisitController.render
);

const uploadPdf = upload.fields([{ name: 'pdf', maxCount: 1 }]);
FUAFromVisitRouter.post(
  '/hashSignatureVerification',
  uploadPdf,
  FUAFromVisitController.hashSignatureVerification
);

FUAFromVisitRouter.post(
  '/:id/generatePDF',
  FUAFromVisitController.generateSignedPdf
);

FUAFromVisitRouter.post(
  '/addFUAinQueue',
  FUAFromVisitController.addFUAinQueue
);

FUAFromVisitRouter.post(
  '/removeFUAFromQueue',
  FUAFromVisitController.removeFUAFromQueue
);

export default FUAFromVisitRouter;
