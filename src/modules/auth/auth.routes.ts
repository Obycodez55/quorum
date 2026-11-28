import { Router } from 'express';
import { AuthService } from './auth.service';
import { AuthController } from './auth.controller';
import { EmailService } from '../../utils/email';
import { OrganizationService } from '../organization/organization.service';
import { AuthGuard } from '../../utils/auth-guard';
import { Validator } from '../../utils/validator';
import { OrganizationLoginDto } from './auth.dto';
import { rateLimit } from '../../utils/rate-limit';

const router = Router();
const emailService = new EmailService();
const organizationService = new OrganizationService();
const authService = new AuthService(emailService, organizationService);
const authController = new AuthController(authService);
const authGuard = new AuthGuard();
const validator = new Validator();

// Covers sending and verifying, so wrong-code guesses are bounded per IP too.
const LOGIN_IP_WINDOW_MS = 15 * 60 * 1000;
const LOGIN_IP_LIMIT = 20;
const CODE_SEND_WINDOW_MS = 60 * 60 * 1000;
const CODE_SEND_LIMIT = 5;

const loginIpLimiter = rateLimit({
    windowMs: LOGIN_IP_WINDOW_MS,
    limit: LOGIN_IP_LIMIT,
    key: 'ip',
});
// Runs after the DTO so the key is a real email. Verify requests (with a code) are not counted.
const codeSendLimiter = rateLimit({
    windowMs: CODE_SEND_WINDOW_MS,
    limit: CODE_SEND_LIMIT,
    key: (req) => String((req.body as OrganizationLoginDto).email).toLowerCase(),
    skip: (req) => Boolean((req.body as OrganizationLoginDto).code),
});

router.post(
    '/login',
    loginIpLimiter,
    validator.validate(OrganizationLoginDto),
    codeSendLimiter,
    authController.login,
);
router.post('/logout', authGuard.authorise(), authController.logout);

export default router;
