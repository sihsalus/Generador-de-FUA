import { Request, Response, NextFunction } from 'express';
require('dotenv').config();

export const authenticate = (req: Request, res: Response, next: NextFunction): void => {
    const token = req.headers['fuagentoken'];
    if (!token || token !== process.env.TOKEN) {
        res.status(401).json({ error: 'Authentication required' });
        return;
    }
    next();
};
