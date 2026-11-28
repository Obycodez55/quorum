import { BrevoClient } from '@getbrevo/brevo';
import config from '../config/config';

export interface EmailMessage {
    to: string;
    subject: string;
    html: string;
}

/** Delivers a rendered email. `EmailService` renders; a transport only sends. */
export interface EmailTransport {
    send(message: EmailMessage): Promise<void>;
}

export class BrevoTransport implements EmailTransport {
    private client?: BrevoClient;

    async send({ to, subject, html }: EmailMessage): Promise<void> {
        // Built on first use so that importing this module never needs a Brevo key.
        this.client ??= new BrevoClient({ apiKey: config.brevoApiKey });
        await this.client.transactionalEmails.sendTransacEmail({
            to: [{ email: to }],
            subject,
            sender: { name: 'Quorum', email: config.brevoSenderEmail },
            htmlContent: html,
        });
    }
}

/** Keeps sent emails in memory. Tests read login codes from `outbox`. */
export class MemoryTransport implements EmailTransport {
    readonly outbox: EmailMessage[] = [];

    send(message: EmailMessage): Promise<void> {
        this.outbox.push(message);
        return Promise.resolve();
    }

    clear(): void {
        this.outbox.length = 0;
    }
}

/**
 * Development only: prints the email, including any code in it, to stdout.
 * This is the one sanctioned exception to "secrets are never logged"; config
 * validation refuses it outside NODE_ENV=development.
 */
export class ConsoleTransport implements EmailTransport {
    send({ to, subject, html }: EmailMessage): Promise<void> {
        const text = html
            .replace(/<style[\s\S]*?<\/style>/gi, '')
            .replace(/<[^>]+>/g, ' ')
            .replace(/\s+/g, ' ')
            .trim();
        process.stdout.write(`\n--- email to ${to}: ${subject}\n${text}\n---\n`);
        return Promise.resolve();
    }
}

/** The single in-memory outbox, shared so tests can see what the app sent. */
export const memoryTransport = new MemoryTransport();

export type EmailTransportName = 'brevo' | 'memory' | 'console';

export function createEmailTransport(name: EmailTransportName): EmailTransport {
    switch (name) {
        case 'brevo':
            return new BrevoTransport();
        case 'memory':
            return memoryTransport;
        case 'console':
            return new ConsoleTransport();
    }
}
