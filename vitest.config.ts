import { defineConfig } from 'vitest/config';

export default defineConfig({
    test: {
        include: ['test/**/*.test.ts'],
        testTimeout: 10_000,
        hookTimeout: 60_000,
        pool: 'forks',
        env: {
            NODE_ENV: 'test',
            EMAIL_TRANSPORT: 'memory',
            LOG_LEVEL: 'silent',
            JWT_SECRET: 'test-only-secret-that-is-at-least-32-chars',
        },
        coverage: {
            provider: 'v8',
            include: ['src/**/*.ts'],
            reporter: ['text', 'html'],
        },
    },
});
