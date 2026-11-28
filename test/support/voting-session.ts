import { Types } from 'mongoose';
import { VotingSession } from '../../src/modules/voting-session/voting-session.model';
import { generateSessionCode } from '../../src/utils/crypto';

const MINUTE = 60 * 1000;
const HOUR = 60 * MINUTE;

export function inFromNow(ms: number): string {
    return new Date(Date.now() + ms).toISOString();
}

/** A valid create body: starts in an hour, lasts two, two positions. */
export function sessionBody(overrides: Record<string, unknown> = {}) {
    return {
        title: 'Executive elections',
        description: 'Annual elections',
        startDate: inFromNow(HOUR),
        endDate: inFromNow(3 * HOUR),
        positions: [
            {
                title: 'President',
                candidates: [
                    { name: 'Ada', tagline: 'Forward', avatarUrl: 'https://example.org/ada.png' },
                    { name: 'Bayo' },
                ],
            },
            { title: 'Secretary', candidates: [{ name: 'Chi' }] },
        ],
        ...overrides,
    };
}

/**
 * Writes a session straight to the database, so a test can have one that is
 * already live or ended (the API refuses a startDate in the past).
 */
export async function insertSession(
    orgId: string,
    { startOffsetMs, endOffsetMs }: { startOffsetMs: number; endOffsetMs: number },
) {
    const now = Date.now();
    const session = await VotingSession.create({
        orgId: new Types.ObjectId(orgId),
        title: 'Inserted session',
        code: generateSessionCode(),
        startDate: new Date(now + startOffsetMs),
        endDate: new Date(now + endOffsetMs),
        positions: [{ title: 'President', candidates: [{ name: 'Ada' }, { name: 'Bayo' }] }],
    });
    return String(session._id);
}

export const LIVE = { startOffsetMs: -HOUR, endOffsetMs: HOUR };
export const ENDED = { startOffsetMs: -3 * HOUR, endOffsetMs: -HOUR };
export const UPCOMING = { startOffsetMs: HOUR, endOffsetMs: 2 * HOUR };
export { MINUTE, HOUR };
