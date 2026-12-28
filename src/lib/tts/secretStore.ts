/**
 * Isolated local-only secret store for Cloud BYOK API keys.
 *
 * Security notes:
 * - Keys are NEVER stored inside `AppSettings` (Dexie `settings` table),
 *   so they are excluded from JSON backups by design.
 * - Uses a dedicated `localStorage` namespace (`rawi_secret_byok_key_v1`)
 *   scoped strictly to the device origin/WebView sandbox.
 * - Limitation: WebView `localStorage` is sandboxed by Android app storage
 *   but is not hardware-backed Android Keystore `EncryptedSharedPreferences`.
 *   Never transmit this key anywhere other than the user-selected TTS endpoint.
 */

const SECRET_KEY_STORAGE = 'rawi_secret_byok_key_v1';

export function getCloudApiKey(): string {
  if (typeof window === 'undefined' || !window.localStorage) return '';
  try {
    return (window.localStorage.getItem(SECRET_KEY_STORAGE) || '').trim();
  } catch {
    return '';
  }
}

export function setCloudApiKey(apiKey: string): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  const trimmed = apiKey.trim();
  try {
    if (!trimmed) {
      window.localStorage.removeItem(SECRET_KEY_STORAGE);
    } else {
      window.localStorage.setItem(SECRET_KEY_STORAGE, trimmed);
    }
  } catch {
    // ignore storage quota errors
  }
}

export function clearCloudApiKey(): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    window.localStorage.removeItem(SECRET_KEY_STORAGE);
  } catch {
    // ignore
  }
}

export function hasCloudApiKey(): boolean {
  return getCloudApiKey().length > 0;
}

export function maskApiKey(key: string): string {
  const clean = key.trim();
  if (!clean) return '';
  if (clean.length <= 8) return '••••••••';
  return `${clean.slice(0, 4)}••••${clean.slice(-4)}`;
}

// Isolated optional Hugging Face token for SILMA TTS v1 (excluded from JSON backups)
const HF_TOKEN_STORAGE = 'rawi_secret_hf_token_v1';

export function getHfToken(): string {
  if (typeof window === 'undefined' || !window.localStorage) return '';
  try {
    return (window.localStorage.getItem(HF_TOKEN_STORAGE) || '').trim();
  } catch {
    return '';
  }
}

export function setHfToken(token: string): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  const clean = token.replace(/[\r\n]/g, '').trim();
  try {
    if (!clean) window.localStorage.removeItem(HF_TOKEN_STORAGE);
    else window.localStorage.setItem(HF_TOKEN_STORAGE, clean);
  } catch {
    // ignore
  }
}

export function clearHfToken(): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    window.localStorage.removeItem(HF_TOKEN_STORAGE);
  } catch {
    // ignore
  }
}

export function hasHfToken(): boolean {
  return getHfToken().length > 0;
}
