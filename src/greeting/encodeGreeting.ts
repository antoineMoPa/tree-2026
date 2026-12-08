/**
 * A greeting travels in the URL: `?m=<base64url(JSON)>`. UTF-8 safe (accents, emoji),
 * URL safe (no +, / or =). Nothing is stored anywhere else.
 */

export interface Greeting {
  title: string;
  message: string;
}

const GREETING_PARAM = 'm';

export function encodeGreetingToBase64Url(greeting: Greeting): string {
  const bytes = new TextEncoder().encode(JSON.stringify({ t: greeting.title, b: greeting.message }));
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function decodeGreetingFromBase64Url(encoded: string): Greeting | null {
  try {
    const base64 = encoded.replace(/-/g, '+').replace(/_/g, '/');
    const binary = atob(base64 + '='.repeat((4 - (base64.length % 4)) % 4));
    const bytes = Uint8Array.from(binary, (char) => char.charCodeAt(0));
    const parsed: unknown = JSON.parse(new TextDecoder().decode(bytes));
    if (typeof parsed !== 'object' || parsed === null) return null;
    const { t, b } = parsed as { t?: unknown; b?: unknown };
    return { title: typeof t === 'string' ? t : '', message: typeof b === 'string' ? b : '' };
  } catch {
    return null;
  }
}

export function readGreetingFromUrl(): Greeting | null {
  const encoded = new URLSearchParams(location.search).get(GREETING_PARAM);
  return encoded ? decodeGreetingFromBase64Url(encoded) : null;
}

/** The share link: this page with only the greeting in the query (no builder, no debug flags). */
export function buildShareLinkForGreeting(greeting: Greeting): string {
  const url = new URL(location.href);
  url.search = '';
  url.hash = '';
  url.searchParams.set(GREETING_PARAM, encodeGreetingToBase64Url(greeting));
  return url.toString();
}
