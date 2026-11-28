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

const GLOBAL_WINDOW_MS = 5 * 60 * 1000;
const GLOBAL_LIMIT = 300;
/** Relative to the /api mount. Health probes come often and from few IPs, so they are never limited. */
const UNLIMITED_PATHS = new Set(['/health']);

/** A backstop over all of /api, per IP. Off in tests unless `enabled` says otherwise. */
export function createGlobalLimiter({
    enabled = config.nodeEnv !== 'test',
    limit = GLOBAL_LIMIT,
}: { enabled?: boolean; limit?: number } = {}): RequestHandler {
    return rateLimit({
        windowMs: GLOBAL_WINDOW_MS,
        limit,
        key: 'ip',
        skip: (req) => !enabled || UNLIMITED_PATHS.has(req.path),
    });
}
