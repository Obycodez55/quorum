import { describe, expect, it } from 'vitest';
import express from 'express';
import request from 'supertest';
import { createGlobalLimiter, resetRateLimits } from '../../src/utils/rate-limit';
import errorHandler from '../../src/utils/error-handler';
import { requestLogger } from '../../src/utils/request-logger';
import { createLogger } from '../../src/utils/logger';

function appWithGlobalLimiter(limit: number) {
    resetRateLimits();
    const app = express();
    app.use(requestLogger(createLogger({ level: 'silent' })));
    app.use('/api', createGlobalLimiter({ enabled: true, limit }));
    app.get('/api/health', (_req, res) => res.send('ok'));
    app.get('/api/thing', (_req, res) => res.send('ok'));
    app.use(errorHandler);
    return app;
}

describe('global rate limiter', () => {
    it('answers 429 once an IP passes the limit', async () => {
        const app = appWithGlobalLimiter(2);
        await request(app).get('/api/thing').expect(200);
        await request(app).get('/api/thing').expect(200);
        const res = await request(app).get('/api/thing').expect(429);
        expect(res.headers['retry-after']).toBeDefined();
    });

    it('never limits the health check', async () => {
        const app = appWithGlobalLimiter(1);
        for (let i = 0; i < 5; i++) {
            await request(app).get('/api/health').expect(200);
        }
        await request(app).get('/api/thing').expect(200);
    });

    it('is off in tests by default', async () => {
        resetRateLimits();
        const app = express();
        app.use('/api', createGlobalLimiter({ limit: 1 }));
        app.get('/api/thing', (_req, res) => res.send('ok'));
        await request(app).get('/api/thing').expect(200);
        await request(app).get('/api/thing').expect(200);
    });
});
