// ---------------------------------------------------------------------------
// Runs the server on http://127.0.0.1:8787 for local testing, against the
// Firestore emulator:
//
//   FIRESTORE_EMULATOR_HOST=127.0.0.1:8181 GCLOUD_PROJECT=demo-allim-mcp npm run dev
//
// Without FIRESTORE_EMULATOR_HOST it uses real Firestore through your
// application default credentials — real users' data, so take care.
// ---------------------------------------------------------------------------
import { createServer, type IncomingMessage } from 'node:http';
import { initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { getFirestore } from 'firebase-admin/firestore';
import { ALLOWED_REDIRECT_PATTERNS, ALLOWED_REDIRECT_URIS, FIREBASE_WEB_CONFIG } from './config';
import { createMcpHandler, type HandlerOptions } from './handler';
import type { IdTokenVerifier } from './oauth';

// The request body, parsed the way Cloud Functions parses it.
async function readBody(req: IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = [];
  for await (const chunk of req) chunks.push(chunk as Buffer);
  const text = Buffer.concat(chunks).toString('utf8');
  if (!text) return undefined;
  const type = req.headers['content-type'] ?? '';
  if (type.includes('application/x-www-form-urlencoded')) return Object.fromEntries(new URLSearchParams(text));
  return JSON.parse(text);
}

export function startDevServer(port: number, overrides: Partial<HandlerOptions> = {}) {
  const verifyIdToken: IdTokenVerifier = token => getAuth().verifyIdToken(token);
  const handle = createMcpHandler(getFirestore(), {
    baseUrl: `http://127.0.0.1:${port}`,
    verifyIdToken,
    allowedRedirectUris: ALLOWED_REDIRECT_URIS,
    allowedRedirectPatterns: ALLOWED_REDIRECT_PATTERNS,
    firebaseWebConfig: FIREBASE_WEB_CONFIG,
    appleSignIn: false,
    ...overrides,
  });
  const server = createServer(async (req, res) => {
    let body: unknown;
    try {
      body = req.method === 'POST' ? await readBody(req) : undefined;
    } catch {
      res.writeHead(400).end('Invalid request body');
      return;
    }
    await handle(req, res, body);
  });
  return new Promise<typeof server>(resolve => server.listen(port, '127.0.0.1', () => resolve(server)));
}

if (require.main === module) {
  initializeApp({ projectId: process.env.GCLOUD_PROJECT });
  const port = Number(process.env.PORT ?? 8787);
  startDevServer(port).then(() => {
    const target = process.env.FIRESTORE_EMULATOR_HOST ? `emulator ${process.env.FIRESTORE_EMULATOR_HOST}` : 'LIVE Firestore';
    console.log(`Allim MCP dev server on http://127.0.0.1:${port}/mcp (${target})`);
  });
}
