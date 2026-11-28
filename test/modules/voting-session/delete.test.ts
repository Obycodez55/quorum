import { afterEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../../../src/app';
import { useTestDatabase } from '../../support/database';
import { registerOrganization, signIn } from '../../support/auth';
import { VotingSession } from '../../../src/modules/voting-session/voting-session.model';
import { Organization } from '../../../src/modules/organization/organization.model';
import { ENDED, LIVE, UPCOMING, insertSession } from '../../support/voting-session';

useTestDatabase();
const app = createApp();

afterEach(() => {
    vi.restoreAllMocks();
});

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

describe('DELETE /api/organizations/:id', () => {
    it('deletes the organization with all its sessions, and no one else’s', async () => {
        const a = await admin('a@example.org');
        const b = await admin('b@example.org');
        await insertSession(a.orgId, UPCOMING);
        await insertSession(a.orgId, ENDED);
        const kept = await insertSession(b.orgId, UPCOMING);

        await a.agent.delete('/api/organizations/me').expect(204);

        expect(await Organization.exists({ _id: a.orgId })).toBeNull();
        const left = await VotingSession.find();
        expect(left.map((s) => String(s._id))).toEqual([kept]);
    });

    it('refuses while one of its sessions is live, and deletes nothing', async () => {
        const { orgId, agent } = await admin();
        await insertSession(orgId, LIVE);
        await insertSession(orgId, UPCOMING);
        await agent.delete('/api/organizations/me').expect(409);
        expect(await Organization.exists({ _id: orgId })).not.toBeNull();
        expect(await VotingSession.countDocuments()).toBe(2);
    });

    it('leaves everything in place when the delete fails part-way', async () => {
        const { orgId, agent } = await admin();
        await insertSession(orgId, UPCOMING);
        vi.spyOn(Organization, 'deleteOne').mockImplementationOnce(() => {
            throw new Error('simulated failure after the sessions were deleted');
        });
        await agent.delete('/api/organizations/me').expect(500);
        expect(await Organization.exists({ _id: orgId })).not.toBeNull();
        expect(await VotingSession.countDocuments()).toBe(1);
    });
});
