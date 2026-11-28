import { describe, expect, it } from 'vitest';
import request from 'supertest';
import { createApp } from '../../../src/app';
import { useTestDatabase } from '../../support/database';
import { lastLoginCode, registerOrganization } from '../../support/auth';

useTestDatabase();
const app = createApp();
const email = 'admin@example.org';

const send = (to: string) => request(app).post('/api/auth/login').send({ email: to });

describe('login rate limits', () => {
    it('allows 5 code sends per email per hour and returns 429 on the 6th', async () => {
        await registerOrganization(app, email);
        for (let i = 0; i < 5; i++) {
            await send(email).expect(200);
        }
        const res = await send(email).expect(429);
        expect(res.body).toMatchObject({
            status: 'error',
            message: 'Too many requests, try again later',
        });
        expect(res.headers['retry-after']).toBeDefined();
        expect(res.headers['ratelimit']).toBeDefined();
    });

    it('counts the email case-insensitively and leaves other emails alone', async () => {
        await registerOrganization(app, email);
        await registerOrganization(app, 'other@example.org', 'Other Union');
        // The organization lookup is case-sensitive, so upper-case sends fail with 401,
        // but they must still count towards the same key.
        for (let i = 0; i < 3; i++) {
            await send(email).expect(200);
        }
        for (let i = 0; i < 2; i++) {
            await send(email.toUpperCase()).expect(401);
        }
        await send(email).expect(429);
        await send('other@example.org').expect(200);
    });

    it('does not count verify requests against the send limit', async () => {
        await registerOrganization(app, email);
        await send(email).expect(200);
        const code = lastLoginCode(email);
        await request(app).post('/api/auth/login').send({ email, code }).expect(200);
        for (let i = 0; i < 4; i++) {
            await send(email).expect(200);
        }
        await send(email).expect(429);
    });

    it('returns 429 on the 21st login request from one IP', async () => {
        for (let i = 0; i < 20; i++) {
            await send(`nobody${i}@example.org`).expect(401);
        }
        const res = await send('nobody-last@example.org').expect(429);
        expect((res.body as { message: string }).message).toBe(
            'Too many requests, try again later',
        );
        expect(res.headers['retry-after']).toBeDefined();
    });
});
