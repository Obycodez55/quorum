import dotenv from 'dotenv';
import type { SignOptions } from 'jsonwebtoken';
import type { EmailTransportName } from '../utils/email-transport';

dotenv.config();

const nodeEnv = process.env.NODE_ENV || 'development';

if (nodeEnv === 'production' && !process.env.JWT_SECRET) {
    throw new Error('JWT_SECRET must be set in production');
}

const config = {
    port: Number(process.env.PORT) || 3000,
    nodeEnv,
    mongoUri: process.env.MONGO_URI || 'mongodb://localhost:27017/quorum',
    brevoApiKey: process.env.BREVO_API_KEY || '',
    brevoSenderEmail: process.env.BREVO_SENDER_EMAIL || 'noreply@quorum.com',
    jwtSecret: process.env.JWT_SECRET || 'dev-only-insecure-secret',
    jwtExpiration: (process.env.JWT_EXPIRATION || '30d') as SignOptions['expiresIn'],
    cookieName: 'organization-token',
    emailTransport: (process.env.EMAIL_TRANSPORT || 'brevo') as EmailTransportName,
};

export default config;
export type Config = typeof config;
