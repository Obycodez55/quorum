import request from 'supertest';
import type { Express } from 'express';
import { expect } from 'vitest';
import { memoryTransport } from '../../src/utils/email-transport';

/** The 6-digit code in the most recent email sent to `email`. */
export function lastLoginCode(email: string): string {
    const message = [...memoryTransport.outbox].reverse().find((m) => m.to === email);
    expect(message, `no email sent to ${email}`).toBeDefined();
    const match = />\s*(\d{6})\s*</.exec(message!.html);
    expect(match, 'no 6-digit code in the email').not.toBeNull();
    return match![1];
}

export async function registerOrganization(
    app: Express,
    email = 'admin@example.org',
    name = 'Example Union',
): Promise<string> {
    const res = await request(app).post('/api/organizations').send({ name, email }).expect(201);
    return String((res.body as { data: { _id: string } }).data._id);
}

/** Signs in through the real two-step flow and returns an agent holding the cookie. */
export async function signIn(app: Express, email: string) {
    const agent = request.agent(app);
    await agent.post('/api/auth/login').send({ email }).expect(200);
    await agent
        .post('/api/auth/login')
        .send({ email, code: lastLoginCode(email) })
        .expect(200);
    return agent;
}
