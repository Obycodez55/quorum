import { Schema, model, Document, Types } from 'mongoose';

// A ballot this size stays far below MongoDB's 16 MB document limit, which the
// embedded model relies on (ADR 0002). DTOs enforce them on input; the schema
// repeats the field-level ones so nothing else can write an oversized ballot.
export const LIMITS = {
    titleLength: 200,
    sessionDescriptionLength: 2000,
    positionDescriptionLength: 1000,
    taglineLength: 280,
    avatarUrlLength: 2048,
    positionsPerSession: 50,
    candidatesPerPosition: 50,
    candidatesPerSession: 500,
} as const;

export interface ICandidate {
    _id: Types.ObjectId;
    name: string;
    tagline?: string;
    avatarUrl?: string;
}

export interface IPosition {
    _id: Types.ObjectId;
    title: string;
    description?: string;
    candidates: ICandidate[];
}

export interface IVotingSession extends Document<Types.ObjectId> {
    orgId: Types.ObjectId;
    title: string;
    description?: string;
    code: string;
    startDate: Date;
    endDate: Date;
    positions: IPosition[];
    createdAt: Date;
    updatedAt: Date;
    /** Mongoose's version key, bumped on every write so concurrent edits can be detected. */
    __v: number;
}

const candidateSchema = new Schema<ICandidate>({
    name: { type: String, required: true, trim: true, maxlength: LIMITS.titleLength },
    tagline: { type: String, trim: true, maxlength: LIMITS.taglineLength },
    avatarUrl: { type: String, trim: true, maxlength: LIMITS.avatarUrlLength },
});

const positionSchema = new Schema<IPosition>({
    title: { type: String, required: true, trim: true, maxlength: LIMITS.titleLength },
    description: { type: String, trim: true, maxlength: LIMITS.positionDescriptionLength },
    candidates: { type: [candidateSchema], required: true },
});

// Positions and candidates are embedded so a ballot is written atomically (ADR 0002).
const votingSessionSchema = new Schema<IVotingSession>(
    {
        orgId: { type: Schema.Types.ObjectId, ref: 'Organization', required: true },
        title: { type: String, required: true, trim: true, maxlength: LIMITS.titleLength },
        description: { type: String, trim: true, maxlength: LIMITS.sessionDescriptionLength },
        code: { type: String, required: true, unique: true, immutable: true },
        startDate: { type: Date, required: true },
        endDate: { type: Date, required: true },
        positions: { type: [positionSchema], required: true },
    },
    { timestamps: true },
);

votingSessionSchema.index({ orgId: 1, startDate: -1 });

export const VotingSession = model<IVotingSession>('VotingSession', votingSessionSchema);
