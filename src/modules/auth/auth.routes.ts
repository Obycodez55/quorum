import { Router } from 'express';
import { AuthService } from './auth.service';
import { AuthController } from './auth.controller';
import { EmailService } from '../../utils/email';
import { OrganizationService } from '../organization/organization.service';
import { AuthGuard } from '../../utils/auth-guard';
import { Validator } from '../../utils/validator';
import { OrganizationLoginDto } from './auth.dto';

const router = Router();
const emailService = new EmailService();
const organizationService = new OrganizationService();
const authService = new AuthService(emailService, organizationService);
const authController = new AuthController(authService);
const authGuard = new AuthGuard();
const validator = new Validator();

router.post('/login', validator.validate(OrganizationLoginDto), authController.login);
router.post('/logout', authGuard.authorise(), authController.logout);

export default router;
