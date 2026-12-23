export async function getRandomBytesAsync(n: number): Promise<Uint8Array> {
  return globalThis.crypto.getRandomValues(new Uint8Array(n));
}
export function getRandomBytes(n: number): Uint8Array {
  return globalThis.crypto.getRandomValues(new Uint8Array(n));
}
export function randomUUID(): string { return globalThis.crypto.randomUUID(); }
