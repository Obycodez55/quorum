import mongoose from 'mongoose';
import { IOrganization, Organization } from './organization.model';
import { VotingSessionService } from '../voting-session/voting-session.service';
import { ConflictException, NotFoundException } from '../../utils/exceptions';
import { CreateOrganizationDto, UpdateOrganizationDto } from './organization.dto';

export class OrganizationService {
    constructor(private readonly votingSessionService = new VotingSessionService()) {}

    async getOrganizationByEmail(email: string): Promise<IOrganization | null> {
        return await Organization.findOne({ email });
    }

    async createOrganization(organization: CreateOrganizationDto): Promise<IOrganization> {
        const existingOrganization = await Organization.findOne({ email: organization.email });
        if (existingOrganization) {
            throw new ConflictException('Organization already exists');
        }
        const newOrganization = await Organization.create(organization);
        return newOrganization.toObject();
    }

    async getOrganizationById(organizationId: string): Promise<IOrganization | null> {
        const organization = await Organization.findById(organizationId);
        if (!organization) {
            throw new NotFoundException('Organization not found');
        }
        return organization.toObject();
    }

    async updateOrganization(
        organizationId: string,
        organizationUpdate: UpdateOrganizationDto,
    ): Promise<IOrganization | null> {
        const existingOrganization = await Organization.findById(organizationId);
        if (!existingOrganization) {
            throw new NotFoundException('Organization not found');
        }
        existingOrganization.set(organizationUpdate);
        await existingOrganization.save();
        return existingOrganization.toObject();
    }

    /**
     * Deletes the organization and everything it owns in one transaction, so a
     * failure part-way leaves it all in place. Refused while voting is open in
     * one of its sessions. Each owning module deletes its own records.
     */
    async deleteOrganization(organizationId: string): Promise<void> {
        await mongoose.connection.transaction(async (session) => {
            const existingOrganization =
                await Organization.findById(organizationId).session(session);
            if (!existingOrganization) {
                throw new NotFoundException('Organization not found');
            }
            await this.votingSessionService.deleteAllForOrganization(
                existingOrganization._id,
                session,
            );
            await Organization.deleteOne({ _id: existingOrganization._id }, { session });
        });
    }
}
