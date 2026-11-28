import { describe, expect, it } from 'vitest';
import request from 'supertest';
import { createApp } from '../../../src/app';
import { useTestDatabase } from '../../support/database';
import { registerOrganization, signIn } from '../../support/auth';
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

type Body<T = Record<string, unknown>> = { status: string; message: string; data: T };
type Session = {
    _id: string;
    code: string;
    status: string;
    positions: { _id: string; title: string; candidates: { _id: string; name: string }[] }[];
    [key: string]: unknown;
};
type Page = { items: Record<string, unknown>[]; page: number; limit: number; total: number };

async function admin(email = 'a@example.org') {
    const orgId = await registerOrganization(app, email);
    return { orgId, agent: await signIn(app, email) };
}

/** 10 positions of 50 candidates (the 500 cap), every string at its maximum length. */
export function largestBallot() {
    return Array.from({ length: 10 }, (_, i) => ({
        title: `${i}`.padEnd(200, 'p'),
        description: 'd'.repeat(1000),
        candidates: Array.from({ length: 50 }, (_, j) => ({
            name: `${i}-${j}`.padEnd(200, 'n'),
            tagline: 't'.repeat(280),
            avatarUrl: `https://example.org/${j}/`.padEnd(2048, 'a'),
        })),
    }));
}

function candidates(n: number, prefix = 'C') {
    return Array.from({ length: n }, (_, i) => ({ name: `${prefix}${i}` }));
}

describe('POST /api/voting-sessions', () => {
    it('creates a session with its ballot, a code and an upcoming status', async () => {
        const { agent } = await admin();
        const res = await agent.post('/api/voting-sessions').send(sessionBody()).expect(201);
        const session = (res.body as Body<Session>).data;

        expect(session.code).toMatch(/^[0-9A-HJKMNP-TV-Z]{4}-[0-9A-HJKMNP-TV-Z]{4}$/);
        expect(session.status).toBe('upcoming');
        expect(session).not.toHaveProperty('orgId');
        expect(session.positions.map((p) => p.title)).toEqual(['President', 'Secretary']);
        expect(session.positions[0].candidates.map((c) => c.name)).toEqual(['Ada', 'Bayo']);
        expect(session.positions[0]._id).toMatch(/^[0-9a-f]{24}$/);
        expect(session.positions[0].candidates[0]).toMatchObject({
            tagline: 'Forward',
            avatarUrl: 'https://example.org/ada.png',
        });
    });

    it('trims strings and returns dates in UTC', async () => {
        const { agent } = await admin();
        const res = await agent
            .post('/api/voting-sessions')
            .send(
                sessionBody({
                    title: '  Spaced  ',
                    startDate: '2027-01-10T10:00:00+01:00',
                    endDate: '2027-01-10T12:00:00+01:00',
                }),
            )
            .expect(201);
        const session = (res.body as Body<Session>).data;
        expect(session.title).toBe('Spaced');
        expect(session.startDate).toBe('2027-01-10T09:00:00.000Z');
    });

    it('requires sign-in', async () => {
        await request(app).post('/api/voting-sessions').send(sessionBody()).expect(401);
    });

    it.each([
        ['a date without a timezone', { startDate: '2027-01-10T10:00:00' }],
        ['a date without a time', { startDate: '2027-01-10' }],
        ['an impossible date', { startDate: '2027-02-30T10:00:00Z' }],
        ['a missing title', { title: '   ' }],
        ['a title over 200 characters', { title: 'x'.repeat(201) }],
        ['a description over 2,000 characters', { description: 'x'.repeat(2001) }],
        ['no positions', { positions: [] }],
        [
            '51 positions',
            {
                positions: Array.from({ length: 51 }, (_, i) => ({
                    title: `P${i}`,
                    candidates: [{ name: 'A' }],
                })),
            },
        ],
        ['a position without candidates', { positions: [{ title: 'P', candidates: [] }] }],
        [
            '51 candidates in a position',
            { positions: [{ title: 'P', candidates: candidates(51) }] },
        ],
        [
            'a position description over 1,000',
            {
                positions: [
                    { title: 'P', description: 'x'.repeat(1001), candidates: [{ name: 'A' }] },
                ],
            },
        ],
        [
            'a tagline over 280',
            { positions: [{ title: 'P', candidates: [{ name: 'A', tagline: 'x'.repeat(281) }] }] },
        ],
        [
            'an http avatarUrl',
            {
                positions: [
                    {
                        title: 'P',
                        candidates: [{ name: 'A', avatarUrl: 'http://example.org/a.png' }],
                    },
                ],
            },
        ],
        [
            'an avatarUrl over 2,048',
            {
                positions: [
                    {
                        title: 'P',
                        candidates: [
                            { name: 'A', avatarUrl: `https://example.org/${'a'.repeat(2048)}` },
                        ],
                    },
                ],
            },
        ],
        ['an unknown field', { allowAll: true }],
        [
            'an unknown nested field',
            { positions: [{ title: 'P', candidates: [{ name: 'A', votes: 3 }] }] },
        ],
        [
            'a position _id on create',
            {
                positions: [
                    { _id: '0123456789abcdef01234567', title: 'P', candidates: [{ name: 'A' }] },
                ],
            },
        ],
        [
            'duplicate position titles',
            {
                positions: [
                    { title: 'Chair', candidates: [{ name: 'A' }] },
                    { title: ' chair ', candidates: [{ name: 'B' }] },
                ],
            },
        ],
        [
            'duplicate candidate names',
            { positions: [{ title: 'P', candidates: [{ name: 'Ada' }, { name: 'ADA' }] }] },
        ],
        [
            'more than 500 candidates',
            {
                positions: Array.from({ length: 11 }, (_, i) => ({
                    title: `P${i}`,
                    candidates: candidates(50),
                })),
            },
        ],
    ])('rejects %s with 400', async (_label, overrides) => {
        const { agent } = await admin();
        const res = await agent
            .post('/api/voting-sessions')
            .send(sessionBody(overrides))
            .expect(400);
        expect((res.body as Body).status).toBe('error');
    });

    it.each([
        ['endDate before startDate', { startDate: inFromNow(2 * HOUR), endDate: inFromNow(HOUR) }],
        [
            'a window under 15 minutes',
            { startDate: inFromNow(HOUR), endDate: inFromNow(HOUR + 14 * MINUTE) },
        ],
        [
            'a window over 30 days',
            { startDate: inFromNow(HOUR), endDate: inFromNow(HOUR + 30 * 24 * HOUR + MINUTE) },
        ],
        [
            'a startDate in the past',
            { startDate: inFromNow(-2 * MINUTE), endDate: inFromNow(HOUR) },
        ],
        [
            'a startDate over a year out',
            { startDate: inFromNow(366 * 24 * HOUR), endDate: inFromNow(366 * 24 * HOUR + HOUR) },
        ],
    ])('rejects %s with 400', async (_label, overrides) => {
        const { agent } = await admin();
        await agent.post('/api/voting-sessions').send(sessionBody(overrides)).expect(400);
    });

    it('accepts a start up to a minute ago, which reads as live', async () => {
        const { agent } = await admin();
        const res = await agent
            .post('/api/voting-sessions')
            .send(sessionBody({ startDate: inFromNow(-30 * 1000), endDate: inFromNow(HOUR) }))
            .expect(201);
        expect((res.body as Body<Session>).data.status).toBe('live');
    });

    it('accepts the largest ballot the limits allow (about 1.2 MB)', async () => {
        const { agent } = await admin();
        const body = sessionBody({ positions: largestBallot() });
        expect(JSON.stringify(body).length).toBeGreaterThan(1.2 * 1024 * 1024);
        await agent.post('/api/voting-sessions').send(body).expect(201);
    });

    it('answers 413 above 2 MB, and other routes keep the 100 kb limit', async () => {
        const { agent } = await admin();
        await agent
            .post('/api/voting-sessions')
            .send(sessionBody({ description: 'x'.repeat(2.1 * 1024 * 1024) }))
            .expect(413);
        await agent
            .put('/api/organizations/me')
            .send({ description: 'x'.repeat(101 * 1024) })
            .expect(413);
    });

    it('limits writes to 60 per 15 minutes per organization', async () => {
        const a = await admin('a@example.org');
        const b = await admin('b@example.org');
        // Invalid bodies still count: the limiter runs before validation.
        for (let i = 0; i < 60; i++) {
            await a.agent.post('/api/voting-sessions').send({}).expect(400);
        }
        await a.agent.post('/api/voting-sessions').send(sessionBody()).expect(429);
        await b.agent.post('/api/voting-sessions').send(sessionBody()).expect(201);
    });
});

describe('GET /api/voting-sessions/:id', () => {
    it('returns the full session to its organization', async () => {
        const { agent } = await admin();
        const created = (
            (await agent.post('/api/voting-sessions').send(sessionBody()).expect(201))
                .body as Body<Session>
        ).data;
        const res = await agent.get(`/api/voting-sessions/${created._id}`).expect(200);
        expect((res.body as Body<Session>).data).toEqual(created);
    });

    it.each([
        ['live', LIVE],
        ['ended', ENDED],
        ['upcoming', UPCOMING],
    ])('reports a %s session as %s', async (status, offsets) => {
        const { orgId, agent } = await admin();
        const id = await insertSession(orgId, offsets);
        const res = await agent.get(`/api/voting-sessions/${id}`).expect(200);
        expect((res.body as Body<Session>).data.status).toBe(status);
    });

    it("answers 404 for another organization's session", async () => {
        const a = await admin('a@example.org');
        const b = await admin('b@example.org');
        const id = await insertSession(b.orgId, UPCOMING);
        await a.agent.get(`/api/voting-sessions/${id}`).expect(404);
    });

    it('answers 400 for a malformed id and 404 for an unknown one', async () => {
        const { agent } = await admin();
        await agent.get('/api/voting-sessions/not-an-id').expect(400);
        await agent.get('/api/voting-sessions/0123456789abcdef01234567').expect(404);
    });
});

describe('GET /api/voting-sessions', () => {
    it("lists only the caller's sessions, newest start first, as summaries", async () => {
        const a = await admin('a@example.org');
        const b = await admin('b@example.org');
        const ended = await insertSession(a.orgId, ENDED);
        const live = await insertSession(a.orgId, LIVE);
        const upcoming = await insertSession(a.orgId, UPCOMING);
        await insertSession(b.orgId, LIVE);

        const res = await a.agent.get('/api/voting-sessions').expect(200);
        const page = (res.body as Body<Page>).data;
        expect(page).toMatchObject({ page: 1, limit: 20, total: 3 });
        expect(page.items.map((s) => s._id)).toEqual([upcoming, live, ended]);
        expect(page.items.map((s) => s.status)).toEqual(['upcoming', 'live', 'ended']);
        expect(page.items[0]).toMatchObject({ positionCount: 1 });
        expect(page.items[0]).not.toHaveProperty('positions');
        expect(page.items[0]).not.toHaveProperty('orgId');
    });

    it.each(['upcoming', 'live', 'ended'])('filters by status=%s', async (status) => {
        const { orgId, agent } = await admin();
        const ids = {
            upcoming: await insertSession(orgId, UPCOMING),
            live: await insertSession(orgId, LIVE),
            ended: await insertSession(orgId, ENDED),
        };
        const res = await agent.get(`/api/voting-sessions?status=${status}`).expect(200);
        const page = (res.body as Body<Page>).data;
        expect(page.items.map((s) => s._id)).toEqual([ids[status as keyof typeof ids]]);
        expect(page.total).toBe(1);
    });

    it('pages with page and limit', async () => {
        const { orgId, agent } = await admin();
        for (let i = 0; i < 5; i++) await insertSession(orgId, UPCOMING);
        const res = await agent.get('/api/voting-sessions?page=2&limit=2').expect(200);
        const page = (res.body as Body<Page>).data;
        expect(page).toMatchObject({ page: 2, limit: 2, total: 5 });
        expect(page.items).toHaveLength(2);
    });

    it.each(['status=open', 'page=0', 'limit=101', 'limit=abc', 'sort=title'])(
        'rejects %s with 400',
        async (query) => {
            const { agent } = await admin();
            await agent.get(`/api/voting-sessions?${query}`).expect(400);
        },
    );
});
