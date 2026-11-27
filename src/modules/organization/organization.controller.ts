import { Request, Response } from 'express';
import { ResponseDto, ResponseStatus } from '../../dtos/response.dto';
import { HttpStatus } from '../../utils/http-enum';
import { OrganizationService } from './organization.service';
import { CreateOrganizationDto, UpdateOrganizationDto } from './organization.dto';

export class OrganizationController {
    constructor(private readonly organizationService: OrganizationService) {}

    createOrganization = async (
        req: Request<Record<string, string>, unknown, CreateOrganizationDto>,
        res: Response,
    ) => {
        const organization = await this.organizationService.createOrganization(req.body);
        const response = new ResponseDto(
            ResponseStatus.SUCCESS,
            'Organization created successfully',
            organization,
        );
        res.status(HttpStatus.CREATED).send(response);
    };

    // `:organizationId` has already been resolved ("me" → the signed-in id) and checked by AuthGuard.ownsOrganization.
    getOrganizationById = async (req: Request<{ organizationId: string }>, res: Response) => {
        const organization = await this.organizationService.getOrganizationById(
            req.params.organizationId,
        );
        const response = new ResponseDto(
            ResponseStatus.SUCCESS,
            'Organization fetched successfully',
            organization,
        );
        res.status(HttpStatus.OK).send(response);
    };

    updateOrganization = async (
        req: Request<{ organizationId: string }, unknown, UpdateOrganizationDto>,
        res: Response,
    ) => {
        const organization = await this.organizationService.updateOrganization(
            req.params.organizationId,
            req.body,
        );
        const response = new ResponseDto(
            ResponseStatus.SUCCESS,
            'Organization updated successfully',
            organization,
        );
        res.status(HttpStatus.OK).send(response);
    };

    deleteOrganization = async (req: Request<{ organizationId: string }>, res: Response) => {
        await this.organizationService.deleteOrganization(req.params.organizationId);
        res.status(HttpStatus.NO_CONTENT).send();
    };
}
