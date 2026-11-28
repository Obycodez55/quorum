import { afterEach, describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import { createApp } from '../../../src/app';
import { useTestDatabase } from '../../support/database';
import { registerOrganization, signIn } from '../../support/auth';
import { VotingSession } from '../../../src/modules/voting-session/voting-session.model';
import { VotingSessionService } from '../../../src/modules/voting-session/voting-session.service';
import {
    ENDED,
    HOUR,
    LIVE,
    MINUTE,
    UPCOMING,
    inFromNow,
    insertSession,
    sessionBody,
} from '../../support/voting-session';

useTestDatabase();
const app = createApp();

afterEach(() => {
    vi.restoreAllMocks();
});

type Candidate = { _id: string; name: string };
type Position = { _id: string; title: string; candidates: Candidate[] };
type Session = {
    _id: string;
    title: string;
    description?: string;
    code: string;
    status: string;
    startDate: string;
    endDate: string;
    positions: Position[];
};
const data = (res: request.Response) => (res.body as { data: Session }).data;

async function admin(email = 'a@example.org') {
    const orgId = await registerOrganization(app, email);
    return { orgId, agent: await signIn(app, email) };
}

async function created(agent: Awaited<ReturnType<typeof admin>>['agent']) {
    return data(await agent.post('/api/voting-sessions').send(sessionBody()).expect(201));
}

describe('PATCH /api/voting-sessions/:id', () => {
    it('changes every field of an upcoming session, keeping the code', async () => {
        const { agent } = await admin();
        const session = await created(agent);
        const startDate = inFromNow(2 * HOUR);
        const endDate = inFromNow(5 * HOUR);
        const res = await agent
            .patch(`/api/voting-sessions/${session._id}`)
            .send({ title: 'Renamed', description: '', startDate, endDate })
            .expect(200);
        expect(data(res)).toMatchObject({
            title: 'Renamed',
            description: '',
            code: session.code,
            startDate: new Date(startDate).toISOString(),
            endDate: new Date(endDate).toISOString(),
            status: 'upcoming',
        });
    });

    it('applies the window rules to an upcoming change', async () => {
        const { agent } = await admin();
        const session = await created(agent);
        const url = `/api/voting-sessions/${session._id}`;
        await agent.patch(url).send({ endDate: session.startDate }).expect(400);
        await agent
            .patch(url)
            .send({ startDate: inFromNow(-5 * MINUTE) })
            .expect(400);
        await agent
            .patch(url)
            .send({ endDate: inFromNow(HOUR + 31 * 24 * HOUR) })
            .expect(400);
    });

    it('rejects an empty body, unknown fields and positions', async () => {
        const { agent } = await admin();
        const session = await created(agent);
        const url = `/api/voting-sessions/${session._id}`;
        await agent.patch(url).send({}).expect(400);
        await agent.patch(url).send({ code: 'AAAA-AAAA' }).expect(400);
        await agent.patch(url).send({ positions: [] }).expect(400);
    });

    it('on a live session, changes title, description and a later endDate', async () => {
        const { orgId, agent } = await admin();
        const id = await insertSession(orgId, LIVE);
        const endDate = inFromNow(4 * HOUR);
        const res = await agent
            .patch(`/api/voting-sessions/${id}`)
            .send({ title: 'Still voting', description: 'Extended', endDate })
            .expect(200);
        expect(data(res)).toMatchObject({
            title: 'Still voting',
            status: 'live',
            endDate: new Date(endDate).toISOString(),
        });
    });

    it('on a live session, refuses startDate, a past endDate and a window over 30 days', async () => {
        const { orgId, agent } = await admin();
        const id = await insertSession(orgId, LIVE);
        const url = `/api/voting-sessions/${id}`;
        await agent
            .patch(url)
            .send({ startDate: inFromNow(HOUR) })
            .expect(409);
        await agent
            .patch(url)
            .send({ endDate: inFromNow(-MINUTE) })
            .expect(400);
        await agent
            .patch(url)
            .send({ endDate: inFromNow(30 * 24 * HOUR) })
            .expect(400);
    });

    it('refuses any change to an ended session', async () => {
        const { orgId, agent } = await admin();
        const id = await insertSession(orgId, ENDED);
        await agent.patch(`/api/voting-sessions/${id}`).send({ title: 'Too late' }).expect(409);
    });

    it("answers 404 for another organization's session", async () => {
        const a = await admin('a@example.org');
        const b = await admin('b@example.org');
        const id = await insertSession(b.orgId, UPCOMING);
        await a.agent.patch(`/api/voting-sessions/${id}`).send({ title: 'Mine now' }).expect(404);
        const stored = await VotingSession.findById(id);
        expect(stored?.title).toBe('Inserted session');
    });
});

describe('POST /api/voting-sessions/:id/end', () => {
    it('ends a live session now', async () => {
        const { orgId, agent } = await admin();
        const id = await insertSession(orgId, LIVE);
        const before = Date.now();
        const res = await agent.post(`/api/voting-sessions/${id}/end`).expect(200);
        const session = data(res);
        expect(session.status).toBe('ended');
        expect(new Date(session.endDate).getTime()).toBeGreaterThanOrEqual(before);
        expect(new Date(session.endDate).getTime()).toBeLessThanOrEqual(Date.now());
        const read = await agent.get(`/api/voting-sessions/${id}`).expect(200);
        expect(data(read).status).toBe('ended');
    });

    it.each([
        ['upcoming', UPCOMING],
        ['ended', ENDED],
    ])('refuses to end an %s session', async (_status, offsets) => {
        const { orgId, agent } = await admin();
        const id = await insertSession(orgId, offsets);
        await agent.post(`/api/voting-sessions/${id}/end`).expect(409);
    });

    it("answers 404 for another organization's session", async () => {
        const a = await admin('a@example.org');
        const b = await admin('b@example.org');
        const id = await insertSession(b.orgId, LIVE);
        await a.agent.post(`/api/voting-sessions/${id}/end`).expect(404);
    });
});

describe('PUT /api/voting-sessions/:id/positions', () => {
    it('replaces the ballot, keeping the ids sent back and minting the rest', async () => {
        const { agent } = await admin();
        const session = await created(agent);
        const [president, secretary] = session.positions;
        const [ada] = president.candidates;

        const res = await agent
            .put(`/api/voting-sessions/${session._id}/positions`)
            .send({
                positions: [
                    {
                        _id: secretary._id,
                        title: 'General Secretary',
                        candidates: [{ name: 'Chi' }],
                    },
                    {
                        _id: president._id,
                        title: 'President',
                        candidates: [{ name: 'Dayo' }, { _id: ada._id, name: 'Ada Lovelace' }],
                    },
                    { title: 'Treasurer', candidates: [{ name: 'Efe' }] },
                ],
            })
            .expect(200);
        const positions = data(res).positions;

        expect(positions.map((p) => p.title)).toEqual([
            'General Secretary',
            'President',
            'Treasurer',
        ]);
        expect(positions[0]._id).toBe(secretary._id);
        expect(positions[1]._id).toBe(president._id);
        expect(positions[1].candidates[1]).toEqual(
            expect.objectContaining({ _id: ada._id, name: 'Ada Lovelace' }),
        );
        expect(positions[1].candidates[0]._id).not.toBe(ada._id);
        expect(positions[2]._id).not.toBe(president._id);
        // The dropped candidate (Bayo) is gone.
        expect(positions.flatMap((p) => p.candidates.map((c) => c.name))).not.toContain('Bayo');
    });

    it('rejects ids that are not in the session, or are under another position', async () => {
        const a = await admin('a@example.org');
        const session = await created(a.agent);
        const other = await created(a.agent);
        const [president, secretary] = session.positions;
        const url = `/api/voting-sessions/${session._id}/positions`;

        await a.agent
            .put(url)
            .send({
                positions: [
                    { _id: other.positions[0]._id, title: 'P', candidates: [{ name: 'A' }] },
                ],
            })
            .expect(400);
        await a.agent
            .put(url)
            .send({
                positions: [
                    {
                        _id: secretary._id,
                        title: 'Secretary',
                        candidates: [{ _id: president.candidates[0]._id, name: 'Ada' }],
                    },
                ],
            })
            .expect(400);
        await a.agent
            .put(url)
            .send({
                positions: [
                    { _id: president._id, title: 'A', candidates: [{ name: 'A' }] },
                    { _id: president._id, title: 'B', candidates: [{ name: 'B' }] },
                ],
            })
            .expect(400);
    });

    it('accepts a ballot over 100 kb', async () => {
        const { agent } = await admin();
        const session = await created(agent);
        const positions = Array.from({ length: 5 }, (_, i) => ({
            title: `Position ${i}`,
            candidates: Array.from({ length: 50 }, (_, j) => ({
                name: `Candidate ${j}`,
                avatarUrl: `https://example.org/${j}/`.padEnd(1000, 'a'),
            })),
        }));
        expect(JSON.stringify({ positions }).length).toBeGreaterThan(100 * 1024);
        await agent
            .put(`/api/voting-sessions/${session._id}/positions`)
            .send({ positions })
            .expect(200);
    });

    it('applies the same limits as create', async () => {
        const { agent } = await admin();
        const session = await created(agent);
        const url = `/api/voting-sessions/${session._id}/positions`;
        await agent.put(url).send({ positions: [] }).expect(400);
        await agent
            .put(url)
            .send({ positions: [{ title: 'P', candidates: [{ name: 'A' }, { name: 'a' }] }] })
            .expect(400);
    });

    it.each([
        ['live', LIVE],
        ['ended', ENDED],
    ])('refuses to change the ballot of a %s session', async (_status, offsets) => {
        const { orgId, agent } = await admin();
        const id = await insertSession(orgId, offsets);
        await agent
            .put(`/api/voting-sessions/${id}/positions`)
            .send({ positions: [{ title: 'P', candidates: [{ name: 'A' }] }] })
            .expect(409);
    });

    it("answers 404 for another organization's session", async () => {
        const a = await admin('a@example.org');
        const b = await admin('b@example.org');
        const id = await insertSession(b.orgId, UPCOMING);
        await a.agent
            .put(`/api/voting-sessions/${id}/positions`)
            .send({ positions: [{ title: 'P', candidates: [{ name: 'A' }] }] })
            .expect(404);
    });
});

describe('state checks at write time', () => {
    const service = new VotingSessionService();

    it('answers 404 when the session is deleted between the read and the write', async () => {
        const { orgId, agent } = await admin();
        const id = await insertSession(orgId, UPCOMING);
        const realFindOne = VotingSession.findOne.bind(VotingSession);
        vi.spyOn(VotingSession, 'findOne').mockImplementationOnce(((filter: object) =>
            realFindOne(filter).then(async (doc) => {
                await VotingSession.deleteOne({ _id: doc?._id });
                return doc;
            })) as never);
        await agent.patch(`/api/voting-sessions/${id}`).send({ title: 'Gone' }).expect(404);
    });

    it('does not change the ballot of a session that went live after it was read', async () => {
        const { orgId } = await admin();
        // Live in the database, but the service is handed a moment when it was still upcoming,
        // as if the clock passed startDate between the read and the write.
        const id = await insertSession(orgId, { startOffsetMs: -1000, endOffsetMs: HOUR });
        const stale = new Date(Date.now() - 10_000);
        await expect(
            service.replacePositions(
                orgId,
                id,
                { positions: [{ title: 'Changed', candidates: [{ name: 'X' }] }] },
                stale,
            ),
        ).rejects.toMatchObject({ status: 409 });
        const stored = await VotingSession.findById(id);
        expect(stored?.positions[0].title).toBe('President');
    });

    it('does not change a session that ended after it was read', async () => {
        const { orgId } = await admin();
        const id = await insertSession(orgId, { startOffsetMs: -HOUR, endOffsetMs: -1000 });
        const stale = new Date(Date.now() - 10_000);
        await expect(service.update(orgId, id, { title: 'Late' }, stale)).rejects.toMatchObject({
            status: 409,
        });
        expect((await VotingSession.findById(id))?.title).toBe('Inserted session');
    });
});

it('every write route shares the per-organization rate limit', async () => {
    const { orgId, agent } = await admin();
    const id = await insertSession(orgId, UPCOMING);
    for (let i = 0; i < 20; i++) {
        await agent.patch(`/api/voting-sessions/${id}`).send({}).expect(400);
        await agent.put(`/api/voting-sessions/${id}/positions`).send({}).expect(400);
        await agent.post(`/api/voting-sessions/${id}/end`).expect(409);
    }
    await agent.patch(`/api/voting-sessions/${id}`).send({ title: 'x' }).expect(429);
});
