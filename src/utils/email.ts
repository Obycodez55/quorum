import ejs from 'ejs';
import path from 'path';
import { InternalServerException } from './exceptions';
import config from '../config/config';
import { createEmailTransport, EmailTransport } from './email-transport';

interface SendEmailOptions {
    to: string;
    subject: string;
    template: string;
    data: Record<string, unknown>;
}

export class EmailService {
    constructor(
        private readonly transport: EmailTransport = createEmailTransport(config.emailTransport),
    ) {}

    private async renderTemplate(template: string, data: Record<string, unknown>) {
        try {
            const templatePath = path.join(__dirname, '../../templates', `${template}.ejs`);
            return await ejs.renderFile(templatePath, data);
        } catch {
            throw new InternalServerException('Failed to render template');
        }
    }

    async sendEmail({ to, subject, template, data }: SendEmailOptions): Promise<void> {
        const html = await this.renderTemplate(template, data);
        try {
            await this.transport.send({ to, subject, html });
        } catch {
            throw new InternalServerException('Failed to send email');
        }
    }

    async sendMany(options: SendEmailOptions[]): Promise<void> {
        await Promise.all(options.map((option) => this.sendEmail(option)));
    }
}
