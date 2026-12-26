import {
  generateApiKey,
  hashApiKey,
  isHashedApiKey,
  isValidApiKeyFormat,
  verifyApiKey,
} from '../src/utils/apiKey';

describe('apiKey (activation code)', () => {
  it('generates unique, well-formed 256-bit keys', () => {
    const keys = new Set(Array.from({ length: 200 }, () => generateApiKey()));
    expect(keys.size).toBe(200);
    for (const k of keys) expect(isValidApiKeyFormat(k)).toBe(true);
  });

  it('stores only a hash, never the plaintext', () => {
    const key = generateApiKey();
    const stored = hashApiKey(key);
    expect(isHashedApiKey(stored)).toBe(true);
    expect(stored).not.toContain(key);
    expect(hashApiKey(key)).toBe(stored); // deterministic lookup
  });

  it('verifies the right key and rejects wrong/tampered keys', () => {
    const key = generateApiKey();
    const stored = hashApiKey(key);
    expect(verifyApiKey(key, stored)).toBe(true);
    expect(verifyApiKey(generateApiKey(), stored)).toBe(false);
    expect(verifyApiKey(key.slice(0, -1) + '0', stored)).toBe(false);
    expect(verifyApiKey('', stored)).toBe(false);
  });

  it('still verifies legacy plaintext-stored keys (pre-hash rows)', () => {
    const legacy = generateApiKey();
    expect(verifyApiKey(legacy, legacy)).toBe(true);
    expect(verifyApiKey(generateApiKey(), legacy)).toBe(false);
  });

  it('rejects malformed keys', () => {
    for (const bad of ['', 'sm_', 'sm_xyz', 'x'.repeat(67), null, undefined, 42]) {
      expect(isValidApiKeyFormat(bad)).toBe(false);
    }
  });
});
