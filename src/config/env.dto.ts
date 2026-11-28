import { IsIn, IsInt, IsOptional, IsString, Matches, Max, Min } from 'class-validator';

export const NODE_ENVS = ['development', 'test', 'production'] as const;
export const EMAIL_TRANSPORTS = ['brevo', 'memory', 'console'] as const;
export const LOG_LEVELS = ['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent'] as const;

/**
 * The shape of the environment, checked field by field. Rules that depend on
 * several variables (production requirements, transport rules) live in
 * `loadConfig`.
 */
export class EnvDto {
    @IsOptional()
    @IsIn(NODE_ENVS)
    NODE_ENV?: (typeof NODE_ENVS)[number];

    @IsOptional()
    @IsInt()
    @Min(1)
    @Max(65535)
    PORT?: number;

    @IsOptional()
    @Matches(/^mongodb(\+srv)?:\/\//, {
        message: 'MONGO_URI must start with mongodb:// or mongodb+srv://',
    })
    MONGO_URI?: string;

    @IsOptional()
    @IsString()
    JWT_SECRET?: string;

    @IsOptional()
    @Matches(/^[1-9]\d*[smhd]$/, {
        message: 'JWT_EXPIRATION must be a duration such as 30d, 12h, 15m or 90s',
    })
    JWT_EXPIRATION?: string;

    @IsOptional()
    @IsIn(EMAIL_TRANSPORTS)
    EMAIL_TRANSPORT?: (typeof EMAIL_TRANSPORTS)[number];

    @IsOptional()
    @IsString()
    BREVO_API_KEY?: string;

    @IsOptional()
    @IsString()
    BREVO_SENDER_EMAIL?: string;

    @IsOptional()
    @IsString()
    CORS_ORIGINS?: string;

    @IsOptional()
    @IsInt()
    @Min(0)
    TRUST_PROXY?: number;

    @IsOptional()
    @IsIn(LOG_LEVELS)
    LOG_LEVEL?: (typeof LOG_LEVELS)[number];
}
