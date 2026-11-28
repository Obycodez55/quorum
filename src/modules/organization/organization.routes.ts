import { Router } from 'express';
import { OrganizationController } from './organization.controller';
import { OrganizationService } from './organization.service';
import { Validator } from '../../utils/validator';
import { CreateOrganizationDto, UpdateOrganizationDto } from './organization.dto';
import { AuthGuard } from '../../utils/auth-guard';
import { validateObjectId } from '../../utils/validate-object-id';

const router = Router();
const organizationService = new OrganizationService();
const organizationController = new OrganizationController(organizationService);
const validator = new Validator();
const authGuard = new AuthGuard();

const ownOrganization = [
    authGuard.authorise(),
    authGuard.ownsOrganization(),
    validateObjectId('organizationId'),
];

router.post(
    '/',
    validator.validate(CreateOrganizationDto),
    organizationController.createOrganization,
);
router.get('/:organizationId', ...ownOrganization, organizationController.getOrganizationById);
router.put(
    '/:organizationId',
    ...ownOrganization,
    validator.validate(UpdateOrganizationDto),
    organizationController.updateOrganization,
);
router.delete('/:organizationId', ...ownOrganization, organizationController.deleteOrganization);

export default router;
