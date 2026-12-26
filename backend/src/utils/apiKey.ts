import { randomBytes, createHash, timingSafeEqual } from 'crypto';

/**
 * API key ("activation code") design:
 * - Generation: 256 bits from crypto.randomBytes (CSPRNG). Never Math.random,
 *   timestamps or sequential ids — keys are unguessable.
 * - Storage: only the SHA-256 hash is stored in the DB (`sha256:<hex>`),
 *   so a database leak does not leak usable keys. The plaintext is shown
 *   to the owner exactly once, at generation/regeneration time.
 * - Verification: hash the presented key and look it up server-side;
 *   comparison of hashes is constant-time.
 * - Legacy rows (plaintext `sm_...` stored before this change) still work:
 *   on first successful use the row is upgraded to the hashed form.
 */
export function generateApiKey(): string {
  return `sm_${randomBytes(32).toString('hex')}`;
}

export function hashApiKey(apiKey: string): string {
  return `sha256:${createHash('sha256').update(apiKey, 'utf8').digest('hex')}`;
}

export function isHashedApiKey(stored: string): boolean {
  return stored.startsWith('sha256:');
}

/** Constant-time check of a presented key against its stored form. */
export function verifyApiKey(presented: string, stored: string): boolean {
  const expected = isHashedApiKey(stored) ? stored : hashApiKey(stored);
  const actual = hashApiKey(presented);
  const a = Buffer.from(actual);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

export function isValidApiKeyFormat(apiKey: unknown): apiKey is string {
  return typeof apiKey === 'string' && /^sm_[0-9a-f]{64}$/.test(apiKey);
}
