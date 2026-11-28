import { describe, expect, it } from 'vitest';
import request from 'supertest';
import { createApp } from '../../../src/app';
import { LoginCode } from '../../../src/modules/auth/login-code.model';
import { memoryTransport } from '../../../src/utils/email-transport';
import { useTestDatabase } from '../../support/database';
import { lastLoginCode, registerOrganization, signIn } from '../../support/auth';

useTestDatabase();
const app = createApp();
const email = 'admin@example.org';

async function requestCode() {
    await request(app).post('/api/auth/login').send({ email }).expect(200);
    return lastLoginCode(email);
}

function wrongCode(code: string) {
    return code === '000000' ? '111111' : '000000';
}

describe('POST /api/auth/login', () => {
    it('emails a code, and the right code sets the auth cookie', async () => {
        await registerOrganization(app, email);
        const code = await requestCode();
        expect(memoryTransport.outbox).toHaveLength(1);
        expect(memoryTransport.outbox[0].subject).toBe('Your Quorum login code');

        const res = await request(app).post('/api/auth/login').send({ email, code }).expect(200);
        const cookie = String(res.headers['set-cookie']);
        expect(cookie).toMatch(/^organization-token=/);
        expect(cookie).toMatch(/HttpOnly/);
        expect(cookie).toMatch(/SameSite=Strict/);
    });

    it('stores only a hash of the code', async () => {
        await registerOrganization(app, email);
        const code = await requestCode();
        const stored = await LoginCode.findOne({ email }).lean();
        expect(stored!.code).not.toBe(code);
        expect(stored!.code).toMatch(/^\$2[aby]\$/);
    });

    it('counts a wrong code as an attempt and burns the code after 5', async () => {
        await registerOrganization(app, email);
        const code = await requestCode();
        const bad = wrongCode(code);

        for (let attempt = 1; attempt <= 4; attempt++) {
            await request(app).post('/api/auth/login').send({ email, code: bad }).expect(401);
            expect((await LoginCode.findOne({ email }))!.attempts).toBe(attempt);
        }
        const fifth = await request(app)
            .post('/api/auth/login')
            .send({ email, code: bad })
            .expect(401);
        expect((fifth.body as { message: string }).message).toMatch(/Too many attempts/);

        // Burned: even the right code no longer works.
        await request(app).post('/api/auth/login').send({ email, code }).expect(401);
    });

    it('rejects an expired code', async () => {
        await registerOrganization(app, email);
        const code = await requestCode();
        await LoginCode.updateOne({ email }, { expiresAt: new Date(Date.now() - 1000) });

        const res = await request(app).post('/api/auth/login').send({ email, code }).expect(401);
        expect((res.body as { message: string }).message).toBe('Code expired');
    });

    it('does not accept a code twice', async () => {
        await registerOrganization(app, email);
        const code = await requestCode();
        await request(app).post('/api/auth/login').send({ email, code }).expect(200);
        await request(app).post('/api/auth/login').send({ email, code }).expect(401);
    });

    it('rejects a code that is not 6 digits', async () => {
        await registerOrganization(app, email);
        await request(app).post('/api/auth/login').send({ email, code: '12345' }).expect(400);
    });
});

describe('POST /api/auth/logout', () => {
    it('clears the auth cookie', async () => {
        await registerOrganization(app, email);
        const agent = await signIn(app, email);
        const res = await agent.post('/api/auth/logout').expect(200);
        expect(String(res.headers['set-cookie'])).toMatch(/organization-token=;/);
        await agent.get('/api/organizations/me').expect(401);
    });

    it('requires a signed-in organization', async () => {
        await request(app).post('/api/auth/logout').expect(401);
    });
});
