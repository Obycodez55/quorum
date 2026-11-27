import type { Server } from 'http';
import { createApp } from './app';
import config from './config/config';
import { connectDB, disconnectDB } from './config/db';

const SHUTDOWN_TIMEOUT_MS = 10_000;

// eslint-disable-next-line no-console -- replaced by the pino logger (#6)
const log = { info: console.log, error: console.error };

let server: Server | undefined;
let shuttingDown = false;

/** Stops accepting connections, lets in-flight requests finish, then disconnects MongoDB. */
async function shutdown(reason: string, exitCode: number): Promise<void> {
    if (shuttingDown) {
        log.error(`${reason} during shutdown, exiting now`);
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
        log.error('Error during shutdown', error);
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
    log.error('Unhandled promise rejection', reason);
    void shutdown('unhandledRejection', 1);
});
process.on('uncaughtException', (error) => {
    log.error('Uncaught exception', error);
    void shutdown('uncaughtException', 1);
});

main().catch((error: unknown) => {
    log.error('Start-up failed', error);
    void shutdown('start-up failure', 1);
});
