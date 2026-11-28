import { describe, expect, it } from 'vitest';
import express from 'express';
import request from 'supertest';
import errorHandler from '../../src/utils/error-handler';
import { requestLogger } from '../../src/utils/request-logger';
import { createLogger } from '../../src/utils/logger';
import { validateObjectId } from '../../src/utils/validate-object-id';

const app = express();
app.use(requestLogger(createLogger({ level: 'silent' })));
app.get(
    '/orgs/:organizationId/votes/:voteId',
    validateObjectId('organizationId', 'voteId'),
    (_req, res) => {
        res.json({ ok: true });
    },
);
app.use(errorHandler);

const GOOD = '507f1f77bcf86cd799439011';

describe('validateObjectId', () => {
    it('lets 24-character hex ids through', async () => {
        await request(app).get(`/orgs/${GOOD}/votes/${GOOD.toUpperCase()}`).expect(200);
    });

    it.each([
        'not-an-id',
        '507f1f77bcf86cd79943901',
        `${GOOD}0`,
        '507f1f77bcf86cd79943901g',
        '%7B%7D',
    ])('rejects %s with the param name in the message', async (bad) => {
        const res = await request(app).get(`/orgs/${bad}/votes/${GOOD}`).expect(400);
        expect(res.body).toMatchObject({ status: 'error', message: 'Invalid organizationId' });
    });

    it('names the second param when that one is bad', async () => {
        const res = await request(app).get(`/orgs/${GOOD}/votes/xyz`).expect(400);
        expect((res.body as { message: string }).message).toBe('Invalid voteId');
    });
});
