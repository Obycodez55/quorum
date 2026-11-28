import { readFileSync } from 'fs';
import { join } from 'path';
import dotenv from 'dotenv';
import { describe, expect, it } from 'vitest';
import {
    ConfigError,
    DEFAULT_MONGO_URI,
    JWT_SECRET_PLACEHOLDER,
    loadConfig,
} from '../../src/config/config';

const SECRET = 'a'.repeat(32);
const brevo = { BREVO_API_KEY: 'key', BREVO_SENDER_EMAIL: 'noreply@example.org' };
const validProduction = {
    NODE_ENV: 'production',
    MONGO_URI: 'mongodb+srv://cluster.example.net/quorum',
    JWT_SECRET: SECRET,
    CORS_ORIGINS: 'https://app.example.org',
    ...brevo,
};

function problemsFor(env: Record<string, string>): string[] {
    try {
        loadConfig(env);
    } catch (error) {
        if (error instanceof ConfigError) return error.problems;
        throw error;
    }
    return [];
}

describe('loadConfig', () => {
    it('applies development defaults', () => {
        const config = loadConfig({ EMAIL_TRANSPORT: 'console' });
        expect(config).toMatchObject({
            nodeEnv: 'development',
            port: 3000,
            mongoUri: DEFAULT_MONGO_URI,
            jwtExpiration: '30d',
            jwtExpirationMs: 30 * 24 * 60 * 60 * 1000,
            emailTransport: 'console',
            corsOrigins: ['http://localhost:5173'],
            trustProxy: 0,
            logLevel: 'info',
        });
        expect(Object.isFrozen(config)).toBe(true);
    });

    it('accepts a complete production config', () => {
        expect(problemsFor(validProduction)).toEqual([]);
    });

    it('lists every problem at once, and never the values', () => {
        const problems = problemsFor({
            NODE_ENV: 'production',
            PORT: '70000',
            JWT_SECRET: 'short-secret-value',
            LOG_LEVEL: 'loud',
        });
        expect(problems.length).toBeGreaterThanOrEqual(6);
        expect(problems.join('\n')).not.toMatch(/short-secret-value|70000|loud/);
        expect(problems).toEqual(
            expect.arrayContaining([
                'MONGO_URI is required in production',
                'CORS_ORIGINS is required in production',
                'JWT_SECRET must be at least 32 characters',
                'BREVO_API_KEY is required when EMAIL_TRANSPORT=brevo',
            ]),
        );
    });

    it.each([
        ['NODE_ENV', 'staging'],
        ['PORT', '0'],
        ['PORT', 'abc'],
        ['MONGO_URI', 'postgres://localhost/quorum'],
        ['JWT_EXPIRATION', 'forever'],
        ['JWT_EXPIRATION', '0d'],
        ['EMAIL_TRANSPORT', 'smtp'],
        ['TRUST_PROXY', '-1'],
        ['LOG_LEVEL', 'verbose'],
    ])('rejects %s=%s', (name, value) => {
        const problems = problemsFor({
            EMAIL_TRANSPORT: 'memory',
            NODE_ENV: 'test',
            [name]: value,
        });
        expect(problems.some((p) => p.startsWith(name))).toBe(true);
    });

    it('requires MONGO_URI, JWT_SECRET and CORS_ORIGINS in production', () => {
        for (const name of ['MONGO_URI', 'JWT_SECRET', 'CORS_ORIGINS'] as const) {
            const env: Record<string, string> = { ...validProduction };
            delete env[name];
            expect(problemsFor(env)).toContain(`${name} is required in production`);
        }
    });

    it('rejects the .env.example JWT secret placeholder', () => {
        expect(problemsFor({ ...validProduction, JWT_SECRET: JWT_SECRET_PLACEHOLDER })).toContain(
            'JWT_SECRET must not be the placeholder from .env.example',
        );
    });

    it('requires the brevo transport in production', () => {
        expect(problemsFor({ ...validProduction, EMAIL_TRANSPORT: 'memory' })).toContain(
            'EMAIL_TRANSPORT must be brevo in production',
        );
    });

    it('allows the console transport only in development', () => {
        expect(problemsFor({ EMAIL_TRANSPORT: 'console' })).toEqual([]);
        expect(problemsFor({ NODE_ENV: 'test', EMAIL_TRANSPORT: 'console' })).toContain(
            'EMAIL_TRANSPORT=console is only allowed when NODE_ENV=development',
        );
    });

    it('requires Brevo settings only with the brevo transport', () => {
        expect(problemsFor({ EMAIL_TRANSPORT: 'brevo' })).toEqual([
            'BREVO_API_KEY is required when EMAIL_TRANSPORT=brevo',
            'BREVO_SENDER_EMAIL is required when EMAIL_TRANSPORT=brevo',
        ]);
        expect(problemsFor({ ...brevo, BREVO_SENDER_EMAIL: 'not-an-email' })).toContain(
            'BREVO_SENDER_EMAIL must be a valid email',
        );
        expect(problemsFor({ NODE_ENV: 'test', EMAIL_TRANSPORT: 'memory' })).toEqual([]);
    });

    it('accepts a list of exact origins and rejects wildcards and paths', () => {
        const config = loadConfig({
            ...validProduction,
            CORS_ORIGINS: 'https://app.example.org, http://localhost:5173',
        });
        expect(config.corsOrigins).toEqual(['https://app.example.org', 'http://localhost:5173']);
        expect(problemsFor({ ...validProduction, CORS_ORIGINS: '*' })[0]).toMatch(
            /\* is not allowed/,
        );
        expect(
            problemsFor({ ...validProduction, CORS_ORIGINS: 'https://app.example.org/' })[0],
        ).toMatch(/no path/);
    });

    it('derives the cookie lifetime from JWT_EXPIRATION', () => {
        expect(loadConfig({ ...validProduction, JWT_EXPIRATION: '12h' }).jwtExpirationMs).toBe(
            12 * 60 * 60 * 1000,
        );
    });

    it('accepts .env.example as it ships, for a first `pnpm dev`', () => {
        const example = dotenv.parse(readFileSync(join(__dirname, '../../.env.example')));
        expect(problemsFor(example)).toEqual([]);
    });

    it('treats empty values as unset', () => {
        expect(loadConfig({ EMAIL_TRANSPORT: 'console', PORT: '' }).port).toBe(3000);
    });
});
