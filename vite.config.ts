import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { TLSSocket } from 'node:tls';
import type { NextFunction } from 'connect';
import { loadEnv, type Plugin } from 'vite';

const SESSION_COOKIE = 'dispatcher_session';
const SESSION_TTL_SECONDS = 8 * 60 * 60;
const MAX_PASSWORD_ATTEMPTS = 5;
const ATTEMPT_WINDOW_MS = 15 * 60 * 1000;
const MAX_REQUEST_BODY_BYTES = 4096;

interface AttemptWindow {
  count: number;
  expiresAt: number;
}

function createDispatcherPasswordPlugin(password: string): Plugin {
  const passwordDigest = password
    ? createHash('sha256').update(password).digest()
    : null;
  const signingKey = randomBytes(32);
  const attempts = new Map<string, AttemptWindow>();

  function sendJson(response: ServerResponse, status: number, body: object) {
    response.statusCode = status;
    response.setHeader('Cache-Control', 'no-store');
    response.setHeader('Content-Type', 'application/json; charset=utf-8');
    response.setHeader('X-Content-Type-Options', 'nosniff');
    response.end(JSON.stringify(body));
  }

  function isValidSession(request: IncomingMessage): boolean {
    const cookieHeader = request.headers.cookie ?? '';
    const cookie = cookieHeader
      .split(';')
      .map((part) => part.trim())
      .find((part) => part.startsWith(`${SESSION_COOKIE}=`))
      ?.slice(SESSION_COOKIE.length + 1);
    if (!cookie) return false;

    const [expiresText, nonce, signature] = cookie.split('.');
    const expiresAt = Number(expiresText);
    if (!Number.isSafeInteger(expiresAt) || expiresAt <= Date.now() || !nonce || !signature) {
      return false;
    }

    const expected = createHmac('sha256', signingKey)
      .update(`${expiresText}.${nonce}`)
      .digest();
    if (!/^[a-f0-9]{64}$/i.test(signature)) return false;
    const actual = Buffer.from(signature, 'hex');
    return actual.length === expected.length && timingSafeEqual(actual, expected);
  }

  function createSession(response: ServerResponse, request: IncomingMessage) {
    const expiresAt = Date.now() + SESSION_TTL_SECONDS * 1000;
    const expiresText = String(expiresAt);
    const nonce = randomBytes(16).toString('hex');
    const signature = createHmac('sha256', signingKey)
      .update(`${expiresText}.${nonce}`)
      .digest('hex');
    const secure = request.socket instanceof TLSSocket || request.headers['x-forwarded-proto'] === 'https';
    const secureAttribute = secure ? '; Secure' : '';
    response.setHeader(
      'Set-Cookie',
      `${SESSION_COOKIE}=${expiresText}.${nonce}.${signature}; HttpOnly; SameSite=Strict; Path=/api/dispatcher-session; Max-Age=${SESSION_TTL_SECONDS}${secureAttribute}`,
    );
  }

  function clearSession(response: ServerResponse, request: IncomingMessage) {
    const secure = request.socket instanceof TLSSocket || request.headers['x-forwarded-proto'] === 'https';
    const secureAttribute = secure ? '; Secure' : '';
    response.setHeader(
      'Set-Cookie',
      `${SESSION_COOKIE}=; HttpOnly; SameSite=Strict; Path=/api/dispatcher-session; Max-Age=0${secureAttribute}`,
    );
  }

  async function readBody(request: IncomingMessage): Promise<{ body: string; tooLarge: boolean }> {
    return new Promise((resolve, reject) => {
      let body = '';
      let tooLarge = false;
      request.setEncoding('utf8');
      request.on('data', (chunk: string) => {
        if (tooLarge) return;
        if (Buffer.byteLength(body, 'utf8') + Buffer.byteLength(chunk, 'utf8') > MAX_REQUEST_BODY_BYTES) {
          tooLarge = true;
          body = '';
          return;
        }
        body += chunk;
      });
      request.on('end', () => resolve({ body, tooLarge }));
      request.on('error', reject);
    });
  }

  const handleRequest = async (
    request: IncomingMessage,
    response: ServerResponse,
    next: NextFunction,
  ) => {
    const pathname = request.url?.split('?')[0];
    if (pathname !== '/api/dispatcher-session') {
      next();
      return;
    }

    if (!passwordDigest) {
      sendJson(response, 503, { error: 'Dispatcher password is not configured on the server.' });
      return;
    }

    if (request.method === 'GET') {
      sendJson(response, 200, { authenticated: isValidSession(request) });
      return;
    }

    if (request.method !== 'POST' && request.method !== 'DELETE') {
      response.setHeader('Allow', 'GET, POST, DELETE');
      sendJson(response, 405, { error: 'Method not allowed.' });
      return;
    }

    const origin = request.headers.origin;
    const host = request.headers.host;
    if (origin && host) {
      try {
        if (new URL(origin).host.toLowerCase() !== host.toLowerCase()) {
          sendJson(response, 403, { error: 'Cross-origin requests are not allowed.' });
          return;
        }
      } catch {
        sendJson(response, 403, { error: 'Invalid request origin.' });
        return;
      }
    }

    if (request.method === 'DELETE') {
      clearSession(response, request);
      sendJson(response, 200, { authenticated: false });
      return;
    }

    const clientId = request.socket.remoteAddress ?? 'unknown';
    const now = Date.now();
    for (const [key, window] of attempts) {
      if (window.expiresAt <= now) attempts.delete(key);
    }
    const currentWindow = attempts.get(clientId);
    if (currentWindow && currentWindow.count >= MAX_PASSWORD_ATTEMPTS) {
      sendJson(response, 429, { error: 'Too many attempts. Try again in 15 minutes.' });
      return;
    }

    let requestBody: { body: string; tooLarge: boolean };
    try {
      requestBody = await readBody(request);
    } catch {
      sendJson(response, 400, { error: 'Could not read the request.' });
      return;
    }
    if (requestBody.tooLarge) {
      sendJson(response, 413, { error: 'Request is too large.' });
      return;
    }

    let candidate = '';
    try {
      const parsed: unknown = JSON.parse(requestBody.body);
      if (typeof parsed === 'object' && parsed !== null && 'password' in parsed) {
        const submittedPassword = (parsed as { password?: unknown }).password;
        if (typeof submittedPassword === 'string') candidate = submittedPassword;
      }
    } catch {
      sendJson(response, 400, { error: 'Invalid request body.' });
      return;
    }

    const candidateDigest = createHash('sha256').update(candidate).digest();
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
    createSession(response, request);
    sendJson(response, 200, { authenticated: true });
  };

  return {
    name: 'dispatcher-password-session',
    configureServer(server) {
      server.middlewares.use((request, response, next) => {
        void handleRequest(request, response, next);
      });
    },
    configurePreviewServer(server) {
      server.middlewares.use((request, response, next) => {
        void handleRequest(request, response, next);
      });
    },
  };
}

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '');
  return {
    plugins: [react(), createDispatcherPasswordPlugin(env.DISPATCHER_PASSWORD ?? '')],
  };
});
