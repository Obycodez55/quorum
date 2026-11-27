import { describe, expect, it } from 'vitest';
import request from 'supertest';
import { createApp } from '../../../src/app';
import { useTestDatabase } from '../../support/database';
import { registerOrganization, signIn } from '../../support/auth';

useTestDatabase();
const app = createApp();

type Body = { status: string; message: string; data?: Record<string, unknown> };

describe('organizations', () => {
    it('registers an organization, and rejects a duplicate email', async () => {
        await registerOrganization(app, 'a@example.org');
        const res = await request(app)
            .post('/api/organizations')
            .send({ name: 'Again', email: 'a@example.org' })
            .expect(409);
        expect((res.body as Body).status).toBe('error');
    });

    it('rejects fields that are not in the DTO', async () => {
        await request(app)
            .post('/api/organizations')
            .send({ name: 'X', email: 'x@example.org', isAdmin: true })
            .expect(400);
    });

    it('resolves "me" to the signed-in organization', async () => {
        const id = await registerOrganization(app, 'a@example.org', 'Union A');
        const agent = await signIn(app, 'a@example.org');
        const res = await agent.get('/api/organizations/me').expect(200);
        expect((res.body as Body).data).toMatchObject({ _id: id, name: 'Union A' });
    });

    it('lets the owner read, update and delete its own organization', async () => {
        const id = await registerOrganization(app, 'a@example.org');
        const agent = await signIn(app, 'a@example.org');
        await agent.get(`/api/organizations/${id}`).expect(200);
        const updated = await agent
            .put(`/api/organizations/${id}`)
            .send({ description: 'Student union' })
            .expect(200);
        expect((updated.body as Body).data).toMatchObject({ description: 'Student union' });
        await agent.delete(`/api/organizations/${id}`).expect(204);
    });

    it('forbids reading, updating or deleting another organization', async () => {
        await registerOrganization(app, 'a@example.org');
        const otherId = await registerOrganization(app, 'b@example.org');
        const agent = await signIn(app, 'a@example.org');

        await agent.get(`/api/organizations/${otherId}`).expect(403);
        await agent.put(`/api/organizations/${otherId}`).send({ name: 'Hijacked' }).expect(403);
        await agent.delete(`/api/organizations/${otherId}`).expect(403);
    });

    it('requires sign-in', async () => {
        const id = await registerOrganization(app, 'a@example.org');
        await request(app).get(`/api/organizations/${id}`).expect(401);
    });
});

describe('unknown routes', () => {
    it('answer 404 with the standard error shape', async () => {
        const res = await request(app).get('/api/does-not-exist').expect(404);
        expect((res.body as Body).status).toBe('error');
    });
});
