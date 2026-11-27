import { Writable } from 'stream';
import { describe, expect, it } from 'vitest';
import express from 'express';
import request from 'supertest';
import { createLogger } from '../../src/utils/logger';
import { requestLogger, resolveRequestId } from '../../src/utils/request-logger';

function capture() {
    const lines: string[] = [];
    const destination = new Writable({
        write(chunk: Buffer, _encoding, callback) {
            lines.push(chunk.toString());
            callback();
        },
    });
    return { lines, destination, text: () => lines.join('') };
}

describe('logger redaction', () => {
    it('censors credential headers and secret fields', () => {
        const out = capture();
        const logger = createLogger({ level: 'info', destination: out.destination });
        logger.info({
            req: {
                headers: {
                    cookie: 'organization-token=SECRET-COOKIE',
                    authorization: 'Bearer SECRET-AUTH',
                },
            },
            res: { headers: { 'set-cookie': ['organization-token=SECRET-SETCOOKIE'] } },
            password: 'SECRET-PW-TOP',
            body: { password: 'SECRET-PW', code: 'SECRET-CODE', otp: 'SECRET-OTP' },
            user: { token: 'SECRET-TOKEN', nested: { secret: 'SECRET-SECRET' } },
        });
        const text = out.text();
        expect(text).not.toMatch(/SECRET-/);
        expect(text).toContain('[REDACTED]');
    });
});

describe('request logging', () => {
    function build(level = 'debug') {
        const out = capture();
        const logger = createLogger({ level, destination: out.destination });
        const app = express();
        app.use(requestLogger(logger));
        app.use(express.json());
        app.post('/api/echo', (request, response) => {
            response.cookie('organization-token', 'SECRET-SETCOOKIE');
            response.json({ password: 'SECRET-RESPONSE-BODY', requestId: request.id });
        });
        app.get('/api/health', (_request, response) => void response.json({ ok: true }));
        app.get('/api/missing', (_request, response) => void response.status(404).json({}));
        return { app, out };
    }

    it('logs method, path, status and requestId but never headers, query or bodies', async () => {
        const { app, out } = build();
        await request(app)
            .post('/api/echo?token=SECRET-QUERY')
            .set('Cookie', 'organization-token=SECRET-COOKIE')
            .set('Authorization', 'Bearer SECRET-AUTH')
            .set('X-Request-Id', 'abc-123')
            .send({ password: 'SECRET-REQUEST-BODY', code: '123456' })
            .expect(200);
        const entry = JSON.parse(out.lines[0]) as Record<string, unknown>;
        expect(entry).toMatchObject({
            req: { method: 'POST', path: '/api/echo' },
            res: { statusCode: 200 },
            requestId: 'abc-123',
            level: 30,
        });
        expect(entry.responseTime).toEqual(expect.any(Number));
        expect(out.text()).not.toMatch(/SECRET-/);
        expect(out.text()).not.toContain('123456');
    });

    it('logs the health check at debug and 4xx as warn, not error', async () => {
        const { app, out } = build();
        await request(app).get('/api/health').expect(200);
        await request(app).get('/api/missing').expect(404);
        const [health, missing] = out.lines.map((l) => JSON.parse(l) as { level: number });
        expect(health.level).toBe(20);
        expect(missing.level).toBe(40);
    });

    it('does not log the health check when the level is info', async () => {
        const { app, out } = build('info');
        await request(app).get('/api/health').expect(200);
        expect(out.lines).toHaveLength(0);
    });
});

describe('resolveRequestId', () => {
    it('keeps a plain id of at most 64 characters', () => {
        expect(resolveRequestId('abc_DEF-123')).toBe('abc_DEF-123');
        expect(resolveRequestId('a'.repeat(64))).toBe('a'.repeat(64));
    });

    it.each(['', 'a'.repeat(65), 'has space', 'semi;colon', 'new\nline', undefined, ['a', 'b']])(
        'replaces %j with a UUID',
        (value) => {
            expect(resolveRequestId(value)).toMatch(/^[0-9a-f-]{36}$/);
        },
    );
});
