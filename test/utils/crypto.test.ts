import { describe, expect, it } from 'vitest';
import {
    BCRYPT_COST,
    VOTER_PASSWORD_ALPHABET,
    compareAgainstDummy,
    compareSecret,
    generateOtp,
    generateSessionCode,
    generateVoterPassword,
    hashSecret,
} from '../../src/utils/crypto';

describe('generateOtp', () => {
    it('is always 6 digits and reaches the leading-zero range', () => {
        const samples = Array.from({ length: 2000 }, generateOtp);
        for (const otp of samples) {
            expect(otp).toMatch(/^\d{6}$/);
        }
        expect(samples.some((otp) => Number(otp) < 100000)).toBe(true);
    });
});

describe('generateVoterPassword', () => {
    it('has a 54-character alphabet without look-alikes', () => {
        expect(VOTER_PASSWORD_ALPHABET).toHaveLength(54);
        expect(new Set(VOTER_PASSWORD_ALPHABET).size).toBe(54);
        for (const char of '0Oo1lISZ') {
            expect(VOTER_PASSWORD_ALPHABET).not.toContain(char);
        }
    });

    it('is 12 characters, all from the alphabet', () => {
        for (let i = 0; i < 500; i++) {
            const password = generateVoterPassword();
            expect(password).toHaveLength(12);
            for (const char of password) {
                expect(VOTER_PASSWORD_ALPHABET).toContain(char);
            }
        }
    });
});

describe('generateSessionCode', () => {
    it('is Crockford Base32 formatted XXXX-XXXX', () => {
        for (let i = 0; i < 500; i++) {
            expect(generateSessionCode()).toMatch(/^[0-9A-HJKMNP-TV-Z]{4}-[0-9A-HJKMNP-TV-Z]{4}$/);
        }
    });
});

describe('hashSecret and compareSecret', () => {
    it('round-trips, rejects a wrong value and uses cost 10', async () => {
        expect(BCRYPT_COST).toBe(10);
        const hash = await hashSecret('s3cret');
        expect(hash.startsWith('$2b$10$')).toBe(true);
        expect(await compareSecret('s3cret', hash)).toBe(true);
        expect(await compareSecret('other', hash)).toBe(false);
    });

    it('compareAgainstDummy resolves false', async () => {
        expect(await compareAgainstDummy('anything')).toBe(false);
    });
});
