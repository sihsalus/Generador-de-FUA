import type { Request, Response } from 'express';

// The recovery reader cannot create a complete protected copy. Refuse writes
// before invoking a controller or parsing an uploaded template during rollback.
export function readOnly(_req: Request, res: Response): void {
    res.status(503).json({ error: 'FUA recovery is read-only' });
}
