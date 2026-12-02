import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { TLSSocket } from 'node:tls';

const SESSION_COOKIE = 'dispatcher_session';
const SESSION_TTL_SECONDS = 8 * 60 * 60;
const MAX_PASSWORD_ATTEMPTS = 5;
const ATTEMPT_WINDOW_MS = 15 * 60 * 1000;
const MAX_REQUEST_BODY_BYTES = 4096;

interface DispatcherRequest extends IncomingMessage {
  body?: unknown;
}

interface AttemptWindow {
  count: number;
  expiresAt: number;
}

const attempts = new Map<string, AttemptWindow>();

function sendJson(response: ServerResponse, status: number, body: object) {
  response.statusCode = status;
  response.setHeader('Cache-Control', 'no-store');
  response.setHeader('Content-Type', 'application/json; charset=utf-8');
  response.setHeader('X-Content-Type-Options', 'nosniff');
  response.end(JSON.stringify(body));
}

function getSigningKey(password: string): Buffer {
  const configuredSecret = process.env.DISPATCHER_SESSION_SECRET || password;
  return createHash('sha256')
    .update(`fehling-dispatch-session\0${configuredSecret}`)
    .digest();
}

function getCookie(request: IncomingMessage): string | undefined {
  return request.headers.cookie
    ?.split(';')
    .map((part) => part.trim())
    .find((part) => part.startsWith(`${SESSION_COOKIE}=`))
    ?.slice(SESSION_COOKIE.length + 1);
}

function isValidSession(request: IncomingMessage, signingKey: Buffer): boolean {
  const cookie = getCookie(request);
  if (!cookie) return false;

  const [expiresText, nonce, signature] = cookie.split('.');
  const expiresAt = Number(expiresText);
  if (!Number.isSafeInteger(expiresAt) || expiresAt <= Date.now() || !nonce || !signature) {
    return false;
  }

  if (!/^[a-f0-9]{64}$/i.test(signature)) return false;
  const expected = createHmac('sha256', signingKey)
    .update(`${expiresText}.${nonce}`)
    .digest();
  const actual = Buffer.from(signature, 'hex');
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}

function isSecureRequest(request: IncomingMessage): boolean {
  const forwardedProto = request.headers['x-forwarded-proto'];
  return request.socket instanceof TLSSocket
    || (typeof forwardedProto === 'string' && forwardedProto.split(',')[0].trim() === 'https');
}

function setSessionCookie(response: ServerResponse, request: IncomingMessage, signingKey: Buffer) {
  const expiresAt = Date.now() + SESSION_TTL_SECONDS * 1000;
  const expiresText = String(expiresAt);
  const nonce = randomBytes(16).toString('hex');
  const signature = createHmac('sha256', signingKey)
    .update(`${expiresText}.${nonce}`)
    .digest('hex');
  const secureAttribute = isSecureRequest(request) ? '; Secure' : '';
  response.setHeader(
    'Set-Cookie',
    `${SESSION_COOKIE}=${expiresText}.${nonce}.${signature}; HttpOnly; SameSite=Strict; Path=/api/dispatcher-session; Max-Age=${SESSION_TTL_SECONDS}${secureAttribute}`,
  );
}

function clearSessionCookie(response: ServerResponse, request: IncomingMessage) {
  const secureAttribute = isSecureRequest(request) ? '; Secure' : '';
  response.setHeader(
    'Set-Cookie',
    `${SESSION_COOKIE}=; HttpOnly; SameSite=Strict; Path=/api/dispatcher-session; Max-Age=0${secureAttribute}`,
  );
}

function isSameOrigin(request: IncomingMessage): boolean {
  const origin = request.headers.origin;
  const host = request.headers.host;
  if (!origin || !host) return true;

  try {
    return new URL(origin).host.toLowerCase() === host.toLowerCase();
  } catch {
    return false;
  }
}

function readSubmittedPassword(body: unknown): { password?: string; error?: 'large' | 'invalid' } {
  let parsed = body;
  if (typeof body === 'string') {
    if (Buffer.byteLength(body, 'utf8') > MAX_REQUEST_BODY_BYTES) return { error: 'large' };
    try {
      parsed = JSON.parse(body) as unknown;
    } catch {
      return { error: 'invalid' };
    }
  }

  if (parsed === undefined || parsed === null) return { error: 'invalid' };
  try {
    if (Buffer.byteLength(JSON.stringify(parsed), 'utf8') > MAX_REQUEST_BODY_BYTES) {
      return { error: 'large' };
    }
  } catch {
    return { error: 'invalid' };
  }

  if (typeof parsed !== 'object' || !('password' in parsed)) return { password: '' };
  const password = (parsed as { password?: unknown }).password;
  return { password: typeof password === 'string' ? password : '' };
}

function getClientId(request: IncomingMessage): string {
  const forwardedFor = request.headers['x-forwarded-for'];
  const forwardedClient = Array.isArray(forwardedFor) ? forwardedFor[0] : forwardedFor;
  return forwardedClient?.split(',')[0].trim() || request.socket.remoteAddress || 'unknown';
}

export default function dispatcherSession(
  request: DispatcherRequest,
  response: ServerResponse,
) {
  const password = process.env.DISPATCHER_PASSWORD ?? '';
  if (!password) {
    sendJson(response, 503, { error: 'Dispatcher password is not configured on the server.' });
    return;
  }

  const passwordDigest = createHash('sha256').update(password).digest();
  const signingKey = getSigningKey(password);

  if (request.method === 'GET') {
    sendJson(response, 200, { authenticated: isValidSession(request, signingKey) });
    return;
  }

  if (request.method !== 'POST' && request.method !== 'DELETE') {
    response.setHeader('Allow', 'GET, POST, DELETE');
    sendJson(response, 405, { error: 'Method not allowed.' });
    return;
  }

  if (!isSameOrigin(request)) {
    sendJson(response, 403, { error: 'Cross-origin requests are not allowed.' });
    return;
  }

  if (request.method === 'DELETE') {
    clearSessionCookie(response, request);
    sendJson(response, 200, { authenticated: false });
    return;
  }

  const clientId = getClientId(request);
  const now = Date.now();
  for (const [key, window] of attempts) {
    if (window.expiresAt <= now) attempts.delete(key);
  }
  const currentWindow = attempts.get(clientId);
  if (currentWindow && currentWindow.count >= MAX_PASSWORD_ATTEMPTS) {
    sendJson(response, 429, { error: 'Too many attempts. Try again in 15 minutes.' });
    return;
  }

  const submitted = readSubmittedPassword(request.body);
  if (submitted.error === 'large') {
    sendJson(response, 413, { error: 'Request is too large.' });
    return;
  }
  if (submitted.error === 'invalid') {
    sendJson(response, 400, { error: 'Invalid request body.' });
    return;
  }

  const candidateDigest = createHash('sha256').update(submitted.password ?? '').digest();
  if (!timingSafeEqual(candidateDigest, passwordDigest)) {
    const window = currentWindow ?? { count: 0, expiresAt: now + ATTEMPT_WINDOW_MS };
    window.count += 1;
    if (!currentWindow && attempts.size >= 1000) {
      const oldestClient = attempts.keys().next().value;
      if (oldestClient) attempts.delete(oldestClient);
    }
    attempts.set(clientId, window);
    sendJson(response, 401, { error: 'Incorrect dispatcher password.' });
    return;
  }

  attempts.delete(clientId);
  setSessionCookie(response, request, signingKey);
  sendJson(response, 200, { authenticated: true });
}
