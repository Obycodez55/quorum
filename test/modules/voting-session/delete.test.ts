import { describe, expect, it } from 'vitest';
import { createApp } from '../../../src/app';
import { useTestDatabase } from '../../support/database';
import { registerOrganization, signIn } from '../../support/auth';
import { VotingSession } from '../../../src/modules/voting-session/voting-session.model';
import { ENDED, LIVE, UPCOMING, insertSession, sessionBody } from '../../support/voting-session';

useTestDatabase();
const app = createApp();

async function admin(email = 'a@example.org') {
    const orgId = await registerOrganization(app, email);
    return { orgId, agent: await signIn(app, email) };
}

describe('DELETE /api/voting-sessions/:id', () => {
    it('deletes an upcoming session', async () => {
        const { orgId, agent } = await admin();
        const id = await insertSession(orgId, UPCOMING);
        await agent.delete(`/api/voting-sessions/${id}`).expect(204);
        await agent.get(`/api/voting-sessions/${id}`).expect(404);
        expect(await VotingSession.countDocuments()).toBe(0);
    });

    it.each([
        ['live', LIVE],
        ['ended', ENDED],
    ])('refuses to delete a %s session', async (_status, offsets) => {
        const { orgId, agent } = await admin();
        const id = await insertSession(orgId, offsets);
        await agent.delete(`/api/voting-sessions/${id}`).expect(409);
        expect(await VotingSession.countDocuments()).toBe(1);
    });

    it("answers 404 for another organization's session", async () => {
        const a = await admin('a@example.org');
        const b = await admin('b@example.org');
        const id = await insertSession(b.orgId, UPCOMING);
        await a.agent.delete(`/api/voting-sessions/${id}`).expect(404);
        expect(await VotingSession.countDocuments()).toBe(1);
    });
});

it('counts deletes against the shared write limit', async () => {
    const { orgId, agent } = await admin();
    const id = await insertSession(orgId, LIVE);
    for (let i = 0; i < 60; i++) {
        await agent.delete(`/api/voting-sessions/${id}`).expect(409);
    }
    await agent.post('/api/voting-sessions').send(sessionBody()).expect(429);
});
