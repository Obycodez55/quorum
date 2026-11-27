import type { Server } from 'http';
import { createApp } from './app';
import config from './config/config';
import { connectDB, disconnectDB } from './config/db';
import log from './utils/logger';

const SHUTDOWN_TIMEOUT_MS = 10_000;

let server: Server | undefined;
let shuttingDown = false;

/** Stops accepting connections, lets in-flight requests finish, then disconnects MongoDB. */
async function shutdown(reason: string, exitCode: number): Promise<void> {
    if (shuttingDown) {
        log.fatal(`${reason} during shutdown, exiting now`);
        process.exit(1);
    }
    shuttingDown = true;
    log.info(`${reason}: shutting down`);

    const forceExit = setTimeout(() => {
        log.error(`Shutdown took longer than ${SHUTDOWN_TIMEOUT_MS} ms, forcing exit`);
        server?.closeAllConnections();
        process.exit(1);
    }, SHUTDOWN_TIMEOUT_MS);
    forceExit.unref();

    try {
        if (server) {
            await new Promise<void>((resolve, reject) =>
                server!.close((error) => (error ? reject(error) : resolve())),
            );
        }
        await disconnectDB();
    } catch (error) {
        log.error({ err: error }, 'Error during shutdown');
        exitCode = 1;
    }
    process.exit(exitCode);
}

async function main(): Promise<void> {
    // Importing config has already validated it (an invalid config exits 1).
    await connectDB();
    const app = createApp();
    server = app.listen(config.port);
    await new Promise<void>((resolve, reject) => {
        server!.once('listening', resolve).once('error', reject);
    });
    log.info(`Quorum API ready on port ${config.port} (${config.nodeEnv})`);
}

process.on('SIGTERM', () => void shutdown('SIGTERM', 0));
process.on('SIGINT', () => void shutdown('SIGINT', 0));
process.on('unhandledRejection', (reason) => {
    log.fatal({ err: reason }, 'Unhandled promise rejection');
    void shutdown('unhandledRejection', 1);
});
process.on('uncaughtException', (error) => {
    log.fatal({ err: error }, 'Uncaught exception');
    void shutdown('uncaughtException', 1);
});

main().catch((error: unknown) => {
    log.fatal({ err: error }, 'Start-up failed');
    void shutdown('start-up failure', 1);
});
