import { describe, expect, it, vi } from 'vitest';
import { createApp } from '../../../src/app';
import { useTestDatabase } from '../../support/database';
import { registerOrganization, signIn } from '../../support/auth';
import { sessionBody } from '../../support/voting-session';

const codes = vi.hoisted(() => ({ queue: [] as string[] }));
vi.mock('../../../src/utils/crypto', async (importOriginal) => {
    const original = await importOriginal<typeof import('../../../src/utils/crypto')>();
    return {
        ...original,
        generateSessionCode: () => codes.queue.shift() ?? original.generateSessionCode(),
    };
});

useTestDatabase();
const app = createApp();

describe('session code collisions', () => {
    it('retries with a new code when the first one is taken', async () => {
        await registerOrganization(app, 'a@example.org');
        const agent = await signIn(app, 'a@example.org');
        codes.queue.push('AAAA-AAAA');
        await agent.post('/api/voting-sessions').send(sessionBody()).expect(201);

        codes.queue.push('AAAA-AAAA', 'AAAA-AAAA', 'BBBB-BBBB');
        const res = await agent.post('/api/voting-sessions').send(sessionBody()).expect(201);
        expect((res.body as { data: { code: string } }).data.code).toBe('BBBB-BBBB');
    });

    it('answers 500 after 5 collisions in a row', async () => {
        await registerOrganization(app, 'a@example.org');
        const agent = await signIn(app, 'a@example.org');
        codes.queue.push('AAAA-AAAA');
        await agent.post('/api/voting-sessions').send(sessionBody()).expect(201);

        codes.queue.push(...Array<string>(5).fill('AAAA-AAAA'), 'CCCC-CCCC');
        await agent.post('/api/voting-sessions').send(sessionBody()).expect(500);
        expect(codes.queue).toEqual(['CCCC-CCCC']);
    });
});
