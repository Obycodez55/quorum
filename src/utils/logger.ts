import pino, { type DestinationStream, type Logger, type LoggerOptions } from 'pino';
import config from '../config/config';

/** Fields that must never reach a log line, at the top level or up to two levels deep. */
export const REDACT_PATHS = [
    'req.headers.cookie',
    'req.headers.authorization',
    'res.headers["set-cookie"]',
    'password',
    'code',
    'otp',
    'token',
    'secret',
    '*.password',
    '*.code',
    '*.otp',
    '*.token',
    '*.secret',
    '*.*.password',
    '*.*.code',
    '*.*.otp',
    '*.*.token',
    '*.*.secret',
];

export interface LoggerSettings {
    level: string;
    /** Pretty-print for local development instead of JSON. */
    pretty?: boolean;
    /** Where to write; defaults to stdout. Tests pass a capture stream. */
    destination?: DestinationStream;
}

/** Builds a logger. Exported so tests can capture output. */
export function createLogger(settings: LoggerSettings): Logger {
    const options: LoggerOptions = {
        level: settings.level,
        redact: { paths: REDACT_PATHS, censor: '[REDACTED]' },
    };
    if (settings.pretty && !settings.destination) {
        options.transport = { target: 'pino-pretty' };
    }
    return settings.destination ? pino(options, settings.destination) : pino(options);
}

const logger = createLogger({
    level: config.logLevel,
    pretty: config.nodeEnv === 'development',
});

export default logger;
