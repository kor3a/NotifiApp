// ---------------------------------------------------------------------------
// Allim MCP server, deployed as the `mcp` Cloud Function.
//
// A remote MCP server (Streamable HTTP) that lets Claude and other AI
// assistants read and edit a signed-in user's Allim stores, items and recipes,
// with its own OAuth authorization server so each person connects their own
// account. It is its own Firebase codebase (see firebase.json) so it deploys,
// scales and fails separately from the push-notification functions.
//
// Public URL (config.ts PUBLIC_URL): https://mcp-tcn5kjzjdq-uc.a.run.app/mcp
// ---------------------------------------------------------------------------
import { initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { getFirestore } from 'firebase-admin/firestore';
import { getStorage } from 'firebase-admin/storage';
import { onRequest } from 'firebase-functions/v2/https';
import {
  ALLOWED_REDIRECT_PATTERNS,
  ALLOWED_REDIRECT_URIS,
  APPLE_SIGN_IN_ENABLED,
  FIREBASE_WEB_CONFIG,
  PUBLIC_URL,
} from './config';
import { createMcpHandler } from './handler';

initializeApp();

// Photos attached to a deleted reminder, as the apps clean them up
// (reminderService.deleteReminder). Download URLs name the object after /o/.
async function deletePhotos(urls: string[]): Promise<void> {
  const bucket = getStorage().bucket();
  await Promise.all(
    urls.map(async url => {
      try {
        const match = /\/o\/([^?]+)/.exec(new URL(url).pathname);
        if (!match) return;
        await bucket.file(decodeURIComponent(match[1])).delete({ ignoreNotFound: true });
      } catch (_) {
        // Best effort, as in the apps: a missing photo must not fail the delete.
      }
    }),
  );
}

const handle = createMcpHandler(getFirestore(), {
  baseUrl: PUBLIC_URL,
  // checkRevoked: a password change or disabled account stops the sign-in.
  verifyIdToken: token => getAuth().verifyIdToken(token, true),
  allowedRedirectUris: ALLOWED_REDIRECT_URIS,
  allowedRedirectPatterns: ALLOWED_REDIRECT_PATTERNS,
  firebaseWebConfig: FIREBASE_WEB_CONFIG,
  appleSignIn: APPLE_SIGN_IN_ENABLED,
  deletePhotos,
});

export const mcp = onRequest(
  {
    region: 'us-central1',
    // Reached from Anthropic's servers (and other AI hosts), so it must be
    // public at the network level. Every MCP request is authenticated in
    // handler.ts; the OAuth endpoints authenticate as the OAuth spec says.
    invoker: 'public',
    memory: '256MiB',
    timeoutSeconds: 60,
    maxInstances: 20,
    concurrency: 40,
  },
  (req, res) => handle(req, res, req.body),
);
