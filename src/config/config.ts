import dotenv from 'dotenv';
import { plainToInstance } from 'class-transformer';
import { isEmail, validateSync } from 'class-validator';
import type { SignOptions } from 'jsonwebtoken';
import { EnvDto, LOG_LEVELS, NODE_ENVS } from './env.dto';
import type { EmailTransportName } from '../utils/email-transport';

export const DEFAULT_MONGO_URI =
    'mongodb://127.0.0.1:27017/quorum?replicaSet=rs0&directConnection=true';
export const JWT_SECRET_PLACEHOLDER = 'change-me-to-a-long-random-string';
const DEV_JWT_SECRET = 'dev-only-insecure-secret-do-not-use-in-production';
const MIN_JWT_SECRET_LENGTH = 32;
const INTEGER_VARIABLES = ['PORT', 'TRUST_PROXY'] as const;
const DURATION_UNIT_MS = { s: 1000, m: 60_000, h: 3_600_000, d: 86_400_000 } as const;

export interface Config {
    readonly nodeEnv: (typeof NODE_ENVS)[number];
    readonly port: number;
    readonly mongoUri: string;
    readonly jwtSecret: string;
    readonly jwtExpiration: SignOptions['expiresIn'];
    /** The JWT lifetime in milliseconds; the auth cookie's maxAge. */
    readonly jwtExpirationMs: number;
    readonly cookieName: string;
    readonly emailTransport: EmailTransportName;
    readonly brevoApiKey: string;
    readonly brevoSenderEmail: string;
    readonly corsOrigins: readonly string[];
    readonly trustProxy: number;
    readonly logLevel: (typeof LOG_LEVELS)[number];
}

/** Thrown with every problem found. Messages name variables, never their values. */
export class ConfigError extends Error {
    constructor(readonly problems: string[]) {
        super(`Invalid configuration:\n${problems.map((p) => `  - ${p}`).join('\n')}`);
        this.name = 'ConfigError';
    }
}

function durationToMs(duration: string): number {
    const unit = duration.slice(-1) as keyof typeof DURATION_UNIT_MS;
    return Number(duration.slice(0, -1)) * DURATION_UNIT_MS[unit];
}

function isExactOrigin(value: string): boolean {
    try {
        return new URL(value).origin === value;
    } catch {
        return false;
    }
}

/** Reads and validates an environment. Pure: it never touches `process`. */
export function loadConfig(env: Record<string, string | undefined>): Config {
    // Empty strings (`FOO=` in .env) count as unset.
    const present: Record<string, unknown> = Object.fromEntries(
        Object.entries(env).filter(([, value]) => value !== undefined && value !== ''),
    );
    // Integers are converted here, not by class-transformer: its implicit
    // conversion needs emitted decorator metadata, which esbuild does not produce.
    for (const name of INTEGER_VARIABLES) {
        const value = present[name];
        if (typeof value === 'string' && /^-?\d+$/.test(value)) present[name] = Number(value);
    }
    const dto = plainToInstance(EnvDto, present);
    const problems = validateSync(dto).flatMap((error) =>
        Object.values(error.constraints ?? {}).map((message) =>
            // class-validator echoes the value in some messages; keep only the rule.
            message.replace(/^.*?(must|should)/, `${error.property} $1`),
        ),
    );

    const nodeEnv = dto.NODE_ENV ?? 'development';
    const production = nodeEnv === 'production';
    const requireInProduction = (name: keyof EnvDto) => {
        if (production && dto[name] === undefined)
            problems.push(`${name} is required in production`);
    };

    requireInProduction('MONGO_URI');
    requireInProduction('JWT_SECRET');
    requireInProduction('CORS_ORIGINS');

    if (dto.JWT_SECRET !== undefined) {
        if (dto.JWT_SECRET.length < MIN_JWT_SECRET_LENGTH) {
            problems.push(`JWT_SECRET must be at least ${MIN_JWT_SECRET_LENGTH} characters`);
        }
        if (dto.JWT_SECRET === JWT_SECRET_PLACEHOLDER) {
            problems.push('JWT_SECRET must not be the placeholder from .env.example');
        }
    }

    const emailTransport = dto.EMAIL_TRANSPORT ?? 'brevo';
    if (production && emailTransport !== 'brevo') {
        problems.push('EMAIL_TRANSPORT must be brevo in production');
    }
    if (emailTransport === 'console' && nodeEnv !== 'development') {
        problems.push('EMAIL_TRANSPORT=console is only allowed when NODE_ENV=development');
    }
    if (emailTransport === 'brevo') {
        if (dto.BREVO_API_KEY === undefined) {
            problems.push('BREVO_API_KEY is required when EMAIL_TRANSPORT=brevo');
        }
        if (dto.BREVO_SENDER_EMAIL === undefined) {
            problems.push('BREVO_SENDER_EMAIL is required when EMAIL_TRANSPORT=brevo');
        }
    }
    if (dto.BREVO_SENDER_EMAIL !== undefined && !isEmail(dto.BREVO_SENDER_EMAIL)) {
        problems.push('BREVO_SENDER_EMAIL must be a valid email');
    }

    const corsOrigins = (dto.CORS_ORIGINS ?? 'http://localhost:5173')
        .split(',')
        .map((origin) => origin.trim())
        .filter(Boolean);
    if (corsOrigins.includes('*')) {
        problems.push('CORS_ORIGINS must list exact origins; * is not allowed');
    } else if (!corsOrigins.every(isExactOrigin)) {
        problems.push(
            'CORS_ORIGINS must be a comma-separated list of origins such as https://app.example.org (scheme, host and optional port; no path)',
        );
    }

    if (problems.length > 0) throw new ConfigError(problems);

    const jwtExpiration = dto.JWT_EXPIRATION ?? '30d';
    return Object.freeze({
        nodeEnv,
        port: dto.PORT ?? 3000,
        mongoUri: dto.MONGO_URI ?? DEFAULT_MONGO_URI,
        jwtSecret: dto.JWT_SECRET ?? DEV_JWT_SECRET,
        jwtExpiration: jwtExpiration as SignOptions['expiresIn'],
        jwtExpirationMs: durationToMs(jwtExpiration),
        cookieName: 'organization-token',
        emailTransport,
        brevoApiKey: dto.BREVO_API_KEY ?? '',
        brevoSenderEmail: dto.BREVO_SENDER_EMAIL ?? '',
        corsOrigins: Object.freeze(corsOrigins),
        trustProxy: dto.TRUST_PROXY ?? 0,
        logLevel: dto.LOG_LEVEL ?? 'info',
    });
}

function loadProcessConfig(): Config {
    // Tests set their environment explicitly; a developer's .env must not leak in.
    if (process.env.NODE_ENV !== 'test') dotenv.config({ quiet: true });
    try {
        return loadConfig(process.env);
    } catch (error) {
        if (error instanceof ConfigError) {
            // The logger is built from config, so it cannot report this.
            process.stderr.write(`${error.message}\n`);
            process.exit(1);
        }
        throw error;
    }
}

/** This module is the only place that reads `process.env`. */
const config: Config = loadProcessConfig();

export default config;
