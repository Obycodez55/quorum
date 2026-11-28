import { randomInt } from 'crypto';
import bcrypt from 'bcrypt';

/** One cost for every stored secret. Cost 12 would make accrediting 1,000 voters take minutes of CPU. */
export const BCRYPT_COST = 10;

// A-Z, a-z and 2-9 is 56 characters. Besides 0 O o 1 l I, uppercase S and Z are
// dropped because they read as 5 and 2 in many fonts. Lowercase s and z keep
// their own shapes, so they stay.
export const VOTER_PASSWORD_ALPHABET = 'ABCDEFGHJKLMNPQRTUVWXYabcdefghijkmnpqrstuvwxyz23456789';
export const VOTER_PASSWORD_LENGTH = 12;

const CROCKFORD_ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
const SESSION_CODE_LENGTH = 8;

function randomString(alphabet: string, length: number): string {
    let result = '';
    for (let i = 0; i < length; i++) {
        result += alphabet[randomInt(alphabet.length)];
    }
    return result;
}

/** 6 digits over the full range 000000-999999. */
export function generateOtp(): string {
    return randomInt(0, 1_000_000).toString().padStart(6, '0');
}

export function generateVoterPassword(): string {
    return randomString(VOTER_PASSWORD_ALPHABET, VOTER_PASSWORD_LENGTH);
}

/**
 * Formatted XXXX-XXXX. It is an identifier every voter is told, not a secret,
 * so it is stored and compared as-is and never hashed.
 */
export function generateSessionCode(): string {
    const raw = randomString(CROCKFORD_ALPHABET, SESSION_CODE_LENGTH);
    return `${raw.slice(0, 4)}-${raw.slice(4)}`;
}

export function hashSecret(plain: string): Promise<string> {
    return bcrypt.hash(plain, BCRYPT_COST);
}

export function compareSecret(plain: string, hash: string): Promise<boolean> {
    return bcrypt.compare(plain, hash);
}

let dummyHash: Promise<string> | undefined;

/** Costs as much as a real compare, so a missing record is not faster than a wrong secret. Always false. */
export async function compareAgainstDummy(plain: string): Promise<false> {
    dummyHash ??= hashSecret('quorum-dummy-secret');
    await bcrypt.compare(plain, await dummyHash);
    return false;
}
