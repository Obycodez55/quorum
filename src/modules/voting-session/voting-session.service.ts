import { mongo, PipelineStage, Types } from 'mongoose';
import { generateSessionCode } from '../../utils/crypto';
import {
    BadRequestException,
    InternalServerException,
    NotFoundException,
} from '../../utils/exceptions';
import {
    CreateVotingSessionDto,
    DEFAULT_PAGE_SIZE,
    ListVotingSessionsQueryDto,
    PositionInputDto,
    SessionStatus,
} from './voting-session.dto';
import { IPosition, IVotingSession, LIMITS, VotingSession } from './voting-session.model';

const MINUTE_MS = 60 * 1000;
const DAY_MS = 24 * 60 * MINUTE_MS;

export const WINDOW = {
    minLengthMs: 15 * MINUTE_MS,
    maxLengthMs: 30 * DAY_MS,
    /** "Start now" from a client whose clock is a little behind still works. */
    startSkewMs: 1 * MINUTE_MS,
    maxStartAheadMs: 365 * DAY_MS,
} as const;

export const CODE_ATTEMPTS = 5;

export interface CandidateResponse {
    _id: string;
    name: string;
    tagline?: string;
    avatarUrl?: string;
}

export interface PositionResponse {
    _id: string;
    title: string;
    description?: string;
    candidates: CandidateResponse[];
}

export interface VotingSessionSummary {
    _id: string;
    title: string;
    description?: string;
    code: string;
    startDate: Date;
    endDate: Date;
    status: SessionStatus;
    positionCount: number;
    createdAt: Date;
    updatedAt: Date;
}

export interface VotingSessionResponse extends Omit<VotingSessionSummary, 'positionCount'> {
    positions: PositionResponse[];
}

export interface VotingSessionPage {
    items: VotingSessionSummary[];
    page: number;
    limit: number;
    total: number;
}

/** upcoming before startDate, live from startDate until endDate, ended from endDate on. */
export function statusAt(startDate: Date, endDate: Date, now: Date): SessionStatus {
    if (now < startDate) return 'upcoming';
    if (now < endDate) return 'live';
    return 'ended';
}

/** The Mongo filter that matches sessions in `status` at `now`. Mirrors `statusAt`. */
export function statusFilter(status: SessionStatus, now: Date) {
    switch (status) {
        case 'upcoming':
            return { startDate: { $gt: now } };
        case 'live':
            return { startDate: { $lte: now }, endDate: { $gt: now } };
        case 'ended':
            return { endDate: { $lte: now } };
    }
}

function toPositionResponse(position: IPosition): PositionResponse {
    return {
        _id: String(position._id),
        title: position.title,
        description: position.description,
        candidates: position.candidates.map((candidate) => ({
            _id: String(candidate._id),
            name: candidate.name,
            tagline: candidate.tagline,
            avatarUrl: candidate.avatarUrl,
        })),
    };
}

function toResponse(session: IVotingSession, now: Date): VotingSessionResponse {
    return {
        _id: String(session._id),
        title: session.title,
        description: session.description,
        code: session.code,
        startDate: session.startDate,
        endDate: session.endDate,
        status: statusAt(session.startDate, session.endDate, now),
        positions: session.positions.map(toPositionResponse),
        createdAt: session.createdAt,
        updatedAt: session.updatedAt,
    };
}

function isDuplicateCode(error: unknown): boolean {
    return (
        error instanceof mongo.MongoServerError &&
        error.code === 11000 &&
        Boolean((error.keyPattern as Record<string, unknown> | undefined)?.code)
    );
}

/**
 * Checks a window against the design's rules. `checkStart` applies the
 * "not in the past, not more than a year out" rule, which only matters when
 * startDate is being set.
 */
export function assertValidWindow(
    startDate: Date,
    endDate: Date,
    now: Date,
    { checkStart }: { checkStart: boolean },
): void {
    if (endDate <= startDate) {
        throw new BadRequestException('endDate must be after startDate');
    }
    const length = endDate.getTime() - startDate.getTime();
    if (length < WINDOW.minLengthMs) {
        throw new BadRequestException('A voting session must last at least 15 minutes');
    }
    if (length > WINDOW.maxLengthMs) {
        throw new BadRequestException('A voting session can last at most 30 days');
    }
    if (checkStart) {
        if (startDate.getTime() < now.getTime() - WINDOW.startSkewMs) {
            throw new BadRequestException('startDate cannot be in the past');
        }
        if (startDate.getTime() > now.getTime() + WINDOW.maxStartAheadMs) {
            throw new BadRequestException('startDate must be within one year');
        }
    }
}

/**
 * Turns the requested positions into what is stored. An `_id` keeps an existing
 * position or candidate (ADR 0002: ballots refer to these ids); it must belong to
 * `existing`, and a candidate's to the position it is sent under.
 */
export function buildPositions(input: PositionInputDto[], existing: IPosition[] = []): IPosition[] {
    const existingById = new Map(existing.map((position) => [String(position._id), position]));
    const seenIds = new Set<string>();
    const titles = new Set<string>();
    let candidateTotal = 0;

    const claimId = (id: string | undefined, known: boolean, what: string): Types.ObjectId => {
        if (id === undefined) return new Types.ObjectId();
        if (!known) throw new BadRequestException(`Unknown ${what} id ${id}`);
        if (seenIds.has(id)) throw new BadRequestException(`Duplicate ${what} id ${id}`);
        seenIds.add(id);
        return new Types.ObjectId(id);
    };

    return input.map((position) => {
        const titleKey = position.title.toLowerCase();
        if (titles.has(titleKey)) {
            throw new BadRequestException(`Duplicate position title "${position.title}"`);
        }
        titles.add(titleKey);

        const previous = position._id ? existingById.get(position._id) : undefined;
        const positionId = claimId(position._id, previous !== undefined, 'position');
        const previousCandidateIds = new Set(previous?.candidates.map((c) => String(c._id)));

        candidateTotal += position.candidates.length;
        if (candidateTotal > LIMITS.candidatesPerSession) {
            throw new BadRequestException(
                `A voting session can have at most ${LIMITS.candidatesPerSession} candidates`,
            );
        }

        const names = new Set<string>();
        const candidates = position.candidates.map((candidate) => {
            const nameKey = candidate.name.toLowerCase();
            if (names.has(nameKey)) {
                throw new BadRequestException(
                    `Duplicate candidate name "${candidate.name}" in "${position.title}"`,
                );
            }
            names.add(nameKey);
            return {
                _id: claimId(
                    candidate._id,
                    candidate._id !== undefined && previousCandidateIds.has(candidate._id),
                    'candidate',
                ),
                name: candidate.name,
                tagline: candidate.tagline,
                avatarUrl: candidate.avatarUrl,
            };
        });

        return {
            _id: positionId,
            title: position.title,
            description: position.description,
            candidates,
        };
    });
}

export class VotingSessionService {
    async create(
        orgId: string,
        input: CreateVotingSessionDto,
        now = new Date(),
    ): Promise<VotingSessionResponse> {
        const startDate = new Date(input.startDate);
        const endDate = new Date(input.endDate);
        assertValidWindow(startDate, endDate, now, { checkStart: true });
        const positions = buildPositions(input.positions);

        for (let attempt = 1; ; attempt++) {
            try {
                const session = await VotingSession.create({
                    orgId,
                    title: input.title,
                    description: input.description,
                    code: generateSessionCode(),
                    startDate,
                    endDate,
                    positions,
                });
                return toResponse(session, now);
            } catch (error) {
                if (!isDuplicateCode(error)) throw error;
                if (attempt >= CODE_ATTEMPTS) {
                    throw new InternalServerException('Could not generate a unique session code');
                }
            }
        }
    }

    async list(
        orgId: string,
        { status, page = 1, limit = DEFAULT_PAGE_SIZE }: ListVotingSessionsQueryDto,
        now = new Date(),
    ): Promise<VotingSessionPage> {
        const match = {
            orgId: new Types.ObjectId(orgId),
            ...(status ? statusFilter(status, now) : {}),
        };
        const pipeline: PipelineStage[] = [
            { $match: match },
            { $sort: { startDate: -1, _id: -1 } },
            { $skip: (page - 1) * limit },
            { $limit: limit },
            {
                $project: {
                    title: 1,
                    description: 1,
                    code: 1,
                    startDate: 1,
                    endDate: 1,
                    createdAt: 1,
                    updatedAt: 1,
                    positionCount: { $size: '$positions' },
                },
            },
        ];
        const [rows, total] = await Promise.all([
            VotingSession.aggregate<Omit<VotingSessionSummary, 'status'>>(pipeline),
            VotingSession.countDocuments(match),
        ]);
        const items = rows.map((row) => ({
            _id: String(row._id),
            title: row.title,
            description: row.description,
            code: row.code,
            startDate: row.startDate,
            endDate: row.endDate,
            status: statusAt(row.startDate, row.endDate, now),
            positionCount: row.positionCount,
            createdAt: row.createdAt,
            updatedAt: row.updatedAt,
        }));
        return { items, page, limit, total };
    }

    async get(orgId: string, id: string, now = new Date()): Promise<VotingSessionResponse> {
        return toResponse(await this.findOwned(orgId, id), now);
    }

    /** Another organization's session is reported as missing, never as forbidden. */
    private async findOwned(orgId: string, id: string): Promise<IVotingSession> {
        const session = await VotingSession.findOne({ _id: id, orgId });
        if (!session) {
            throw new NotFoundException('Voting session not found');
        }
        return session;
    }
}
