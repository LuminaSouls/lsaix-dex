/**
 * Crypto polyfill — MUST be the very first import in index.ts, before Expo,
 * App, viem or @noble/* evaluate. React Native (Hermes) has no
 * crypto.getRandomValues, so viem's generateMnemonic() (via @noble/hashes
 * randomBytes) threw "crypto.getRandomValues must be defined" right after
 * Google sign-in and the automatic wallet was never created.
 *
 * Primary: react-native-get-random-values (native CSPRNG, autolinked by
 * expo prebuild). Fallback: expo-crypto's synchronous native getRandomBytes,
 * so wallet creation still works even if the native module is unavailable
 * (e.g. Expo Go). Never Math.random.
 */
try {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  require('react-native-get-random-values');
} catch { /* fall through to the expo-crypto fallback below */ }

const g = globalThis as { crypto?: Crypto };
if (!g.crypto || typeof g.crypto.getRandomValues !== 'function') {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { getRandomBytes } = require('expo-crypto') as typeof import('expo-crypto');
  const getRandomValues = <T extends ArrayBufferView>(array: T): T => {
    const bytes = new Uint8Array(array.buffer, array.byteOffset, array.byteLength);
    // expo-crypto caps each call at 1024 bytes; fill in chunks.
    for (let off = 0; off < bytes.length; off += 1024) {
      bytes.set(getRandomBytes(Math.min(1024, bytes.length - off)), off);
    }
    return array;
  };
  g.crypto = { ...(g.crypto ?? {}), getRandomValues } as Crypto;
}
export {};
