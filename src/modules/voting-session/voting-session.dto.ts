import { Transform, Type } from 'class-transformer';
import {
    ArrayMaxSize,
    ArrayMinSize,
    IsArray,
    IsIn,
    IsInt,
    IsISO8601,
    IsMongoId,
    IsNotEmpty,
    IsOptional,
    IsString,
    IsUrl,
    Matches,
    Max,
    MaxLength,
    Min,
    ValidateNested,
} from 'class-validator';
import { LIMITS } from './voting-session.model';

const trim = () =>
    Transform(({ value }: { value: unknown }) =>
        typeof value === 'string' ? value.trim() : value,
    );

/** ISO 8601 with a time and an explicit zone, so "10:00" can never mean the server's local time. */
const DATE_WITH_ZONE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d{1,3})?)?(Z|[+-]\d{2}:\d{2})$/;
const zonedDate = () => (target: object, key: string) => {
    IsISO8601({ strict: true }, { message: `${key} must be a valid ISO 8601 date` })(target, key);
    Matches(DATE_WITH_ZONE, {
        message: `${key} must include a time and a timezone (Z or an offset such as +01:00)`,
    })(target, key);
};

export class CandidateInputDto {
    /** Sent back on a positions replace to keep the candidate's id. */
    @IsOptional()
    @IsMongoId()
    _id?: string;

    @trim()
    @IsString()
    @IsNotEmpty()
    @MaxLength(LIMITS.titleLength)
    name!: string;

    @trim()
    @IsOptional()
    @IsString()
    @MaxLength(LIMITS.taglineLength)
    tagline?: string;

    @trim()
    @IsOptional()
    @IsString()
    @MaxLength(LIMITS.avatarUrlLength)
    @IsUrl(
        { protocols: ['https'], require_protocol: true },
        { message: 'avatarUrl must be an https URL' },
    )
    avatarUrl?: string;
}

export class PositionInputDto {
    /** Sent back on a positions replace to keep the position's id. */
    @IsOptional()
    @IsMongoId()
    _id?: string;

    @trim()
    @IsString()
    @IsNotEmpty()
    @MaxLength(LIMITS.titleLength)
    title!: string;

    @trim()
    @IsOptional()
    @IsString()
    @MaxLength(LIMITS.positionDescriptionLength)
    description?: string;

    @IsArray()
    @ArrayMinSize(1)
    @ArrayMaxSize(LIMITS.candidatesPerPosition)
    @ValidateNested({ each: true })
    @Type(() => CandidateInputDto)
    candidates!: CandidateInputDto[];
}

export class CreateVotingSessionDto {
    @trim()
    @IsString()
    @IsNotEmpty()
    @MaxLength(LIMITS.titleLength)
    title!: string;

    @trim()
    @IsOptional()
    @IsString()
    @MaxLength(LIMITS.sessionDescriptionLength)
    description?: string;

    @zonedDate()
    startDate!: string;

    @zonedDate()
    endDate!: string;

    @IsArray()
    @ArrayMinSize(1)
    @ArrayMaxSize(LIMITS.positionsPerSession)
    @ValidateNested({ each: true })
    @Type(() => PositionInputDto)
    positions!: PositionInputDto[];
}

export const SESSION_STATUSES = ['upcoming', 'live', 'ended'] as const;
export type SessionStatus = (typeof SESSION_STATUSES)[number];

export const DEFAULT_PAGE_SIZE = 20;
export const MAX_PAGE_SIZE = 100;

export class ListVotingSessionsQueryDto {
    @IsOptional()
    @IsIn(SESSION_STATUSES)
    status?: SessionStatus;

    @IsOptional()
    @Type(() => Number)
    @IsInt()
    @Min(1)
    page?: number;

    @IsOptional()
    @Type(() => Number)
    @IsInt()
    @Min(1)
    @Max(MAX_PAGE_SIZE)
    limit?: number;
}

/** Every field optional; the service refuses an empty update and applies the state rules. */
export class UpdateVotingSessionDto {
    @trim()
    @IsOptional()
    @IsString()
    @IsNotEmpty()
    @MaxLength(LIMITS.titleLength)
    title?: string;

    @trim()
    @IsOptional()
    @IsString()
    @MaxLength(LIMITS.sessionDescriptionLength)
    description?: string;

    @IsOptional()
    @zonedDate()
    startDate?: string;

    @IsOptional()
    @zonedDate()
    endDate?: string;
}

export class ReplacePositionsDto {
    @IsArray()
    @ArrayMinSize(1)
    @ArrayMaxSize(LIMITS.positionsPerSession)
    @ValidateNested({ each: true })
    @Type(() => PositionInputDto)
    positions!: PositionInputDto[];
}
