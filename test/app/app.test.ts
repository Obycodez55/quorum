import { Writable } from 'stream';
import { describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import mongoose from 'mongoose';
import express from 'express';
import { createApp } from '../../src/app';
import errorHandler from '../../src/utils/error-handler';
import { InternalServerException } from '../../src/utils/exceptions';
import { requestLogger } from '../../src/utils/request-logger';
import { createLogger } from '../../src/utils/logger';
import { useTestDatabase } from '../support/database';
import { registerOrganization, signIn } from '../support/auth';

useTestDatabase();
const app = createApp();

type Body = { status: string; message: string; data?: Record<string, unknown> };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

describe('request ids', () => {
    it('echoes a valid incoming X-Request-Id', async () => {
        const res = await request(app).get('/api/health').set('X-Request-Id', 'req_123-abc');
        expect(res.headers['x-request-id']).toBe('req_123-abc');
    });

    it('generates a UUID when none is sent', async () => {
        const res = await request(app).get('/api/health');
        expect(res.headers['x-request-id']).toMatch(UUID);
    });

    it('replaces an over-long or malformed id with a UUID', async () => {
        const long = await request(app).get('/api/health').set('X-Request-Id', 'a'.repeat(65));
        expect(long.headers['x-request-id']).toMatch(UUID);
        const bad = await request(app).get('/api/health').set('X-Request-Id', 'bad id!');
        expect(bad.headers['x-request-id']).toMatch(UUID);
    });

    it('puts the id on error responses too', async () => {
        const res = await request(app).get('/api/nope').set('X-Request-Id', 'trace-1').expect(404);
        expect(res.headers['x-request-id']).toBe('trace-1');
    });
});

describe('unhandled errors', () => {
    it('answers 500 with the request id and logs the error with its stack and id', async () => {
        const lines: string[] = [];
        const destination = new Writable({
            write(chunk: Buffer, _encoding, callback) {
                lines.push(chunk.toString());
                callback();
            },
        });
        const failing = express();
        failing.use(requestLogger(createLogger({ level: 'info', destination })));
        failing.get('/boom', () => {
            throw new Error('database exploded');
        });
        failing.use(errorHandler);

        const res = await request(failing)
            .get('/boom')
            .set('X-Request-Id', 'trace-500')
            .expect(500);
        expect(res.body).toEqual({
            status: 'error',
            message: 'Something went wrong',
            data: { requestId: 'trace-500' },
        });
        expect(JSON.stringify(res.body)).not.toContain('database exploded');

        type Entry = { level: number; requestId: string; err?: { message: string; stack: string } };
        const entries = lines.map((l) => JSON.parse(l) as Entry);
        const logged = entries.find((e) => e.err);
        expect(logged).toMatchObject({ level: 50, requestId: 'trace-500' });
        expect(logged!.err!.message).toBe('database exploded');
        expect(logged!.err!.stack).toContain('database exploded');
    });

    it('adds the request id to a deliberate 5xx domain exception', async () => {
        const failing = express();
        failing.use(requestLogger(createLogger({ level: 'silent' })));
        failing.get('/boom', () => {
            throw new InternalServerException('Failed to send email');
        });
        failing.use(errorHandler);

        const res = await request(failing)
            .get('/boom')
            .set('X-Request-Id', 'trace-5xx')
            .expect(500);
        expect(res.body).toEqual({
            status: 'error',
            message: 'Failed to send email',
            data: { reason: 'Internal Server Error', requestId: 'trace-5xx' },
        });
    });

    it('returns 500 with data.requestId from the real app when a query fails', async () => {
        await registerOrganization(app, 'a@example.org');
        const spy = vi
            .spyOn(mongoose.Query.prototype, 'exec')
            .mockRejectedValueOnce(new Error('connection lost'));
        const res = await request(app)
            .post('/api/organizations')
            .send({ name: 'X', email: 'x@example.org' });
        spy.mockRestore();
        expect(res.status).toBe(500);
        expect((res.body as Body).data).toEqual({ requestId: res.headers['x-request-id'] });
    });

    it('maps a Mongoose CastError to 400 "Invalid id"', async () => {
        const casting = express();
        casting.use(requestLogger(createLogger({ level: 'silent' })));
        casting.get('/cast', async () => {
            await mongoose.connection.collection('probe').findOne({}); // keep the model machinery honest
            const Probe = mongoose.model('CastProbe', new mongoose.Schema({ name: String }));
            await Probe.findById('not-an-id');
        });
        casting.use(errorHandler);
        const res = await request(casting).get('/cast').expect(400);
        expect(res.body).toMatchObject({ status: 'error', message: 'Invalid id' });
    });
});

describe('body parsing', () => {
    it('answers 400 "Malformed JSON body" for unparseable JSON', async () => {
        const res = await request(app)
            .post('/api/organizations')
            .set('Content-Type', 'application/json')
            .send('{"name": ')
            .expect(400);
        expect(res.body).toMatchObject({ status: 'error', message: 'Malformed JSON body' });
    });

    it('answers 413 "Request body too large" above 100 kb', async () => {
        const res = await request(app)
            .post('/api/organizations')
            .send({ name: 'x'.repeat(101 * 1024), email: 'big@example.org' })
            .expect(413);
        expect(res.body).toMatchObject({ status: 'error', message: 'Request body too large' });
    });

    it('does not parse URL-encoded bodies', async () => {
        await request(app)
            .post('/api/organizations')
            .type('form')
            .send('name=Union&email=form@example.org')
            .expect(400);
    });
});

describe('organization id params', () => {
    it('still resolves "me" after validation was added', async () => {
        await registerOrganization(app, 'a@example.org');
        const agent = await signIn(app, 'a@example.org');
        await agent.get('/api/organizations/me').expect(200);
    });

    // ownsOrganization runs first and compares the param with the caller's own id,
    // so a malformed id is answered 403 there; validateObjectId is defence in depth
    // and is covered directly in test/utils/validate-object-id.test.ts.
    it('does not leak a 500 for a malformed id', async () => {
        await registerOrganization(app, 'a@example.org');
        const agent = await signIn(app, 'a@example.org');
        await agent.get('/api/organizations/not-an-id').expect(403);
    });
});

describe('CORS', () => {
    const LISTED = 'http://localhost:5173';

    it('allows a listed origin with credentials and exposes the headers', async () => {
        const res = await request(app).get('/api/health').set('Origin', LISTED).expect(200);
        expect(res.headers['access-control-allow-origin']).toBe(LISTED);
        expect(res.headers['access-control-allow-credentials']).toBe('true');
        expect(res.headers['access-control-expose-headers']).toBe(
            'X-Request-Id,RateLimit-Policy,RateLimit,Retry-After',
        );
    });

    it('answers a preflight from a listed origin', async () => {
        const res = await request(app)
            .options('/api/organizations')
            .set('Origin', LISTED)
            .set('Access-Control-Request-Method', 'PUT')
            .set('Access-Control-Request-Headers', 'content-type,x-request-id')
            .expect(204);
        expect(res.headers['access-control-allow-origin']).toBe(LISTED);
        expect(res.headers['access-control-allow-methods']).toBe('GET,POST,PUT,PATCH,DELETE');
        expect(res.headers['access-control-allow-headers']).toBe('Content-Type,X-Request-Id');
        expect(res.headers['access-control-max-age']).toBe('600');
    });

    it('sends no CORS headers to an unlisted origin', async () => {
        const res = await request(app)
            .get('/api/health')
            .set('Origin', 'https://evil.example.com')
            .expect(200);
        expect(res.headers['access-control-allow-origin']).toBeUndefined();
        expect(res.headers['access-control-allow-credentials']).toBeUndefined();
    });

    it('lets requests without an Origin through', async () => {
        const res = await request(app).get('/api/health').expect(200);
        expect(res.headers['access-control-allow-origin']).toBeUndefined();
    });
});
