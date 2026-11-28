import { ClientSession, mongo, PipelineStage, Types, UpdateQuery } from 'mongoose';
import { generateSessionCode } from '../../utils/crypto';
import {
    BadRequestException,
    ConflictException,
    InternalServerException,
    NotFoundException,
} from '../../utils/exceptions';
import {
    CreateVotingSessionDto,
    DEFAULT_PAGE_SIZE,
    ListVotingSessionsQueryDto,
    PositionInputDto,
    ReplacePositionsDto,
    SessionStatus,
    UpdateVotingSessionDto,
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

const MESSAGES = {
    tooLong: 'A voting session can last at most 30 days',
    deleteNotUpcoming: 'Only an upcoming voting session can be deleted',
} as const;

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

function statusOf(session: Pick<IVotingSession, 'startDate' | 'endDate'>, now: Date) {
    return statusAt(session.startDate, session.endDate, now);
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

type SessionFields = Pick<
    IVotingSession,
    '_id' | 'title' | 'description' | 'code' | 'startDate' | 'endDate' | 'createdAt' | 'updatedAt'
>;

/** The fields every response shape shares; `orgId` is deliberately not one of them. */
function baseResponse(session: SessionFields, now: Date) {
    return {
        _id: String(session._id),
        title: session.title,
        description: session.description,
        code: session.code,
        startDate: session.startDate,
        endDate: session.endDate,
        status: statusOf(session, now),
        createdAt: session.createdAt,
        updatedAt: session.updatedAt,
    };
}

function toResponse(session: IVotingSession, now: Date): VotingSessionResponse {
    return { ...baseResponse(session, now), positions: session.positions.map(toPositionResponse) };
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
        throw new BadRequestException(MESSAGES.tooLong);
    }
    if (checkStart) {
        assertValidStart(startDate, now);
    }
}

function assertValidStart(startDate: Date, now: Date): void {
    if (startDate.getTime() < now.getTime() - WINDOW.startSkewMs) {
        throw new BadRequestException('startDate cannot be in the past');
    }
    if (startDate.getTime() > now.getTime() + WINDOW.maxStartAheadMs) {
        throw new BadRequestException('startDate must be within one year');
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
            VotingSession.aggregate<SessionFields & { positionCount: number }>(pipeline),
            VotingSession.countDocuments(match),
        ]);
        const items = rows.map((row) => ({
            ...baseResponse(row, now),
            positionCount: row.positionCount,
        }));
        return { items, page, limit, total };
    }

    async get(orgId: string, id: string, now = new Date()): Promise<VotingSessionResponse> {
        return toResponse(await this.findOwned(orgId, id), now);
    }

    /**
     * Upcoming: any field. Live: title and description, and endDate to a time
     * after now (within the 30-day cap). Ended: nothing.
     */
    async update(
        orgId: string,
        id: string,
        input: UpdateVotingSessionDto,
        now = new Date(),
    ): Promise<VotingSessionResponse> {
        if (Object.keys(input).length === 0) {
            throw new BadRequestException('Send at least one field to change');
        }
        const session = await this.findOwned(orgId, id);
        const status = statusOf(session, now);
        if (status === 'ended') {
            throw new ConflictException('An ended voting session cannot be changed');
        }

        const startDate = input.startDate ? new Date(input.startDate) : session.startDate;
        const endDate = input.endDate ? new Date(input.endDate) : session.endDate;
        if (status === 'live') {
            if (input.startDate !== undefined) {
                throw new ConflictException('startDate cannot change once voting has started');
            }
            if (input.endDate !== undefined) {
                if (endDate <= now) {
                    throw new BadRequestException(
                        'endDate must be in the future; use the end route to end voting now',
                    );
                }
                if (endDate.getTime() - startDate.getTime() > WINDOW.maxLengthMs) {
                    throw new BadRequestException(MESSAGES.tooLong);
                }
            }
        } else {
            assertValidWindow(startDate, endDate, now, {
                checkStart: input.startDate !== undefined,
            });
        }

        const changes: Partial<Pick<IVotingSession, 'title' | 'description'>> & {
            startDate?: Date;
            endDate?: Date;
        } = {};
        if (input.title !== undefined) changes.title = input.title;
        if (input.description !== undefined) changes.description = input.description;
        if (input.startDate !== undefined) changes.startDate = startDate;
        if (input.endDate !== undefined) changes.endDate = endDate;

        const updated = await this.writeInState(session, status, { $set: changes });
        return toResponse(updated, now);
    }

    /** Replaces the ballot while the session is upcoming, keeping every `_id` sent back. */
    async replacePositions(
        orgId: string,
        id: string,
        input: ReplacePositionsDto,
        now = new Date(),
    ): Promise<VotingSessionResponse> {
        const session = await this.findOwned(orgId, id);
        const status = statusOf(session, now);
        if (status !== 'upcoming') {
            throw new ConflictException(
                'Positions and candidates cannot change once voting has started',
            );
        }
        const positions = buildPositions(input.positions, session.positions);
        const updated = await this.writeInState(session, status, { $set: { positions } });
        return toResponse(updated, now);
    }

    async end(orgId: string, id: string, now = new Date()): Promise<VotingSessionResponse> {
        const session = await this.findOwned(orgId, id);
        const status = statusOf(session, now);
        if (status !== 'live') {
            throw new ConflictException('Only a live voting session can be ended');
        }
        const updated = await this.writeInState(session, status, (writeNow) => ({
            $set: { endDate: writeNow },
        }));
        return toResponse(updated, new Date(updated.endDate));
    }

    /** Only an upcoming session can be deleted: from the moment voting opens it is a record. */
    async delete(orgId: string, id: string, now = new Date()): Promise<void> {
        const session = await this.findOwned(orgId, id);
        if (statusOf(session, now) !== 'upcoming') {
            throw new ConflictException(MESSAGES.deleteNotUpcoming);
        }
        // The state is checked again at the moment of the write, as in writeInState.
        const { deletedCount } = await VotingSession.deleteOne({
            _id: session._id,
            orgId: session.orgId,
            ...statusFilter('upcoming', new Date()),
        });
        if (deletedCount === 0) {
            await this.explainMiss(session, MESSAGES.deleteNotUpcoming);
        }
    }

    /**
     * Deletes every session of an organization inside the caller's transaction,
     * refusing (409) if one is live at the moment of the delete. Live sessions are
     * left out of the delete and then counted, so a session that opens while this
     * runs aborts the transaction instead of being deleted.
     */
    async deleteAllForOrganization(orgId: Types.ObjectId, session: ClientSession): Promise<void> {
        const now = new Date();
        await VotingSession.deleteMany(
            { orgId, $or: [statusFilter('upcoming', now), statusFilter('ended', now)] },
            { session },
        );
        if (await VotingSession.exists({ orgId }).session(session)) {
            throw new ConflictException(
                'An organization cannot be deleted while one of its voting sessions is live',
            );
        }
    }

    /**
     * Applies `update` only if the session is still in `status` at the moment of
     * the write and nobody else changed it since it was read (`__v`). The checks
     * done before the write were against that read; this makes them hold.
     */
    private async writeInState(
        session: IVotingSession,
        status: SessionStatus,
        update: UpdateQuery<IVotingSession> | ((writeNow: Date) => UpdateQuery<IVotingSession>),
    ): Promise<IVotingSession> {
        const writeNow = new Date();
        const query = typeof update === 'function' ? update(writeNow) : update;
        const updated = await VotingSession.findOneAndUpdate(
            {
                _id: session._id,
                orgId: session.orgId,
                __v: session.__v,
                ...statusFilter(status, writeNow),
            },
            { ...query, $inc: { __v: 1 } },
            { new: true, runValidators: true },
        );
        if (!updated) {
            return this.explainMiss(
                session,
                'The voting session changed while it was being updated; read it again and retry',
            );
        }
        return updated;
    }

    /** A guarded write matched nothing: 404 if the session is gone, otherwise 409. */
    private async explainMiss(session: IVotingSession, conflict: string): Promise<never> {
        if (!(await VotingSession.exists({ _id: session._id, orgId: session.orgId }))) {
            throw new NotFoundException('Voting session not found');
        }
        throw new ConflictException(conflict);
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
