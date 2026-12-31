import { afterAll, beforeAll, describe, expect, jest, test } from '@jest/globals';
import express from 'express';
import type { AddressInfo } from 'node:net';
import type { Server } from 'node:http';
import visitRouter from './FUAFromVisitRouter';

jest.mock('../controllers/FUAFromVisitController', () => {
    const ok = (_req: express.Request, res: express.Response) => res.sendStatus(204);
    return { __esModule: true, default: {
        create: ok, getById: ok, addFUAinQueueFromDatabase: ok, listAll: ok, render: ok,
        hashSignatureVerification: ok, generateSignedPdf: ok, addFUAinQueue: ok, removeFUAFromQueue: ok,
    } };
});
jest.mock('../middleware/multerMemory', () => ({ upload: { fields: () => jest.fn() } }));

describe('visit access', () => {
    let server: Server;
    let url: string;
    const token = 'simulated-visit-token';

    beforeAll(async () => {
        jest.replaceProperty(process, 'env', { ...process.env, TOKEN: token });
        const app = express();
        app.use('/visit', visitRouter);
        server = app.listen(0, '127.0.0.1');
        await new Promise<void>((resolve, reject) => {
            server.once('listening', resolve);
            server.once('error', reject);
        });
        url = 'http://127.0.0.1:' + (server.address() as AddressInfo).port + '/visit';
    });

    afterAll(async () => {
        jest.restoreAllMocks();
        await new Promise<void>((resolve, reject) => server.close(err => err ? reject(err) : resolve()));
    });

    test.each([
        ['POST', '/', 503],
        ['GET', '/example', 204],
        ['GET', '/example/addFUAinQueueFromDatabase', 503],
        ['POST', '/example/render', 204],
        ['POST', '/example/generatePDF', 204],
        ['POST', '/addFUAinQueue', 503],
        ['POST', '/removeFUAFromQueue', 503],
    ] as const)('%s %s uses the service header', async (method, route, success) => {
        expect((await fetch(url + route, { method })).status).toBe(401);
        expect((await fetch(url + route, { method, headers: { fuagentoken: 'invalid' } })).status).toBe(401);
        expect((await fetch(url + route, { method, headers: { fuagentoken: token } })).status).toBe(success);
    });
});
