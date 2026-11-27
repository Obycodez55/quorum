import { Request, RequestHandler } from 'express';
import { ipKeyGenerator, MemoryStore, rateLimit as expressRateLimit } from 'express-rate-limit';
import config from '../config/config';
import { TooManyRequestsException } from './exceptions';

// The memory store is correct for one process only: each process counts on its
// own, so N processes allow N times the limit. Phase 5 changes the store if
// the API scales out.
const stores = new Set<MemoryStore>();

export interface RateLimitOptions {
    windowMs: number;
    limit: number;
    /** 'ip' keys on req.ip (honours `trust proxy`); a function returns its own key. */
    key: 'ip' | ((req: Request) => string);
    skip?: (req: Request) => boolean;
}

export function rateLimit({ windowMs, limit, key, skip }: RateLimitOptions): RequestHandler {
    const store = new MemoryStore();
    stores.add(store);
    return expressRateLimit({
        windowMs,
        limit,
        store,
        standardHeaders: 'draft-7',
        legacyHeaders: false,
        keyGenerator: key === 'ip' ? (req) => ipKeyGenerator(req.ip ?? '') : (req) => key(req),
        skip: skip ? (req) => skip(req) : undefined,
        // The library sets the RateLimit and Retry-After headers before calling
        // this, and they stay on the response, so the error handler stays the
        // only place a response body is built.
        handler: (_req, _res, next) => next(new TooManyRequestsException()),
    });
}

/** Clears every counter, for tests. */
export function resetRateLimits(): void {
    for (const store of stores) {
        void store.resetAll();
    }
}

/** A backstop over all of /api. Off in tests. */
export function createGlobalLimiter(): RequestHandler {
    return rateLimit({
        windowMs: 5 * 60 * 1000,
        limit: 300,
        key: 'ip',
        skip: () => config.nodeEnv === 'test',
    });
}
