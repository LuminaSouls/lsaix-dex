const store = new Map<string, string>();
(globalThis as { __secureStore?: Map<string, string> }).__secureStore = store;
export const WHEN_UNLOCKED_THIS_DEVICE_ONLY = 1;
export type SecureStoreOptions = { keychainAccessible?: number };
export async function getItemAsync(k: string): Promise<string | null> { return store.get(k) ?? null; }
export async function setItemAsync(k: string, v: string): Promise<void> { store.set(k, v); }
export async function deleteItemAsync(k: string): Promise<void> { store.delete(k); }
