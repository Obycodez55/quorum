import { Schema, model, Document } from 'mongoose';

export interface ILoginCode extends Document {
    email: string;
    code: string;
    attempts: number;
    expiresAt: Date;
    createdAt: Date;
    updatedAt: Date;
}

const loginCodeSchema = new Schema<ILoginCode>(
    {
        email: { type: String, required: true, index: true },
        code: { type: String, required: true },
        attempts: { type: Number, default: 0 },
        // MongoDB removes the document automatically once expiresAt has passed.
        expiresAt: { type: Date, required: true, expires: 0 },
    },
    { timestamps: true },
);

export const LoginCode = model<ILoginCode>('LoginCode', loginCodeSchema);
