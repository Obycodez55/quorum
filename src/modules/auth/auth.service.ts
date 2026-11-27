import crypto from 'crypto';
import bcrypt from 'bcrypt';
import jwt from 'jsonwebtoken';
import { EmailService } from '../../utils/email';
import { OrganizationLoginDto } from './auth.dto';
import { OrganizationService } from '../organization/organization.service';
import { UnauthorizedException } from '../../utils/exceptions';
import { LoginCode } from './login-code.model';
import config from '../../config/config';

const CODE_TTL_MINUTES = 10;
const MAX_CODE_ATTEMPTS = 5;

type LoginResult = { emailSent: true } | { emailSent: false; token: string };

export class AuthService {
    constructor(
        private readonly emailService: EmailService,
        private readonly organizationService: OrganizationService,
    ) {}

    async organizationLogin({ email, code }: OrganizationLoginDto): Promise<LoginResult> {
        const organization = await this.organizationService.getOrganizationByEmail(email);
        if (!organization) {
            throw new UnauthorizedException('Invalid email or code');
        }

        if (!code) {
            await this.sendLoginCode(email, organization.name);
            return { emailSent: true };
        }

        await this.verifyLoginCode(email, code);

        const token = jwt.sign({ email, id: String(organization._id) }, config.jwtSecret, {
            expiresIn: config.jwtExpiration,
        });
        return { emailSent: false, token };
    }

    private async sendLoginCode(email: string, organizationName: string) {
        await LoginCode.deleteMany({ email });
        const code = crypto.randomInt(100000, 1000000).toString();
        const hashedCode = await bcrypt.hash(code, 10);
        await LoginCode.create({
            email,
            code: hashedCode,
            expiresAt: new Date(Date.now() + CODE_TTL_MINUTES * 60 * 1000),
        });

        await this.emailService.sendEmail({
            to: email,
            subject: 'Your Quorum login code',
            template: 'login-code',
            data: { code, organizationName, expiresInMinutes: CODE_TTL_MINUTES },
        });
    }

    /** Throws unless the code is valid. A valid code is consumed so it cannot be reused. */
    private async verifyLoginCode(email: string, code: string): Promise<void> {
        const loginCode = await LoginCode.findOne({ email });
        if (!loginCode) {
            throw new UnauthorizedException('Invalid email or code');
        }
        if (loginCode.expiresAt < new Date()) {
            await loginCode.deleteOne();
            throw new UnauthorizedException('Code expired');
        }

        const isMatch = await bcrypt.compare(code, loginCode.code);
        if (!isMatch) {
            loginCode.attempts += 1;
            if (loginCode.attempts >= MAX_CODE_ATTEMPTS) {
                await loginCode.deleteOne();
                throw new UnauthorizedException('Too many attempts. Request a new code');
            }
            await loginCode.save();
            throw new UnauthorizedException('Invalid email or code');
        }

        await loginCode.deleteOne();
    }
}
