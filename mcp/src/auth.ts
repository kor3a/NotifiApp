// ---------------------------------------------------------------------------
// Who is calling.
//
// Every MCP request carries `Authorization: Bearer <token>`, one of:
//   allim_at_…   an OAuth access token, issued by oauth.ts after the user
//                signed in with their Allim account (mcp_oauth_tokens/{hash})
//   allim_pat_…  a personal access token, issued by scripts/token.mjs for
//                testing (mcp_tokens/{hash})
// Only SHA-256 hashes of tokens are stored. The Firestore rules deny clients
// all access to both collections; only this server and the script use them.
// ---------------------------------------------------------------------------
import { createHash, randomBytes } from 'node:crypto';
import type { Firestore } from 'firebase-admin/firestore';

export const TOKENS_COLLECTION = 'mcp_tokens';
export const OAUTH_TOKENS_COLLECTION = 'mcp_oauth_tokens';
export const TOKEN_PREFIX = 'allim_pat_';
export const ACCESS_TOKEN_PREFIX = 'allim_at_';
export const REFRESH_TOKEN_PREFIX = 'allim_rt_';

export interface AllimUser {
  /** The app username, which is also the users/{doc} ID. */
  userId: string;
  email: string;
  name: string;
  /** isSubscribed or adminSubscribed, as the Firestore rules read it. */
  isPremium: boolean;
}

export function hashToken(token: string): string {
  return createHash('sha256').update(token, 'utf8').digest('hex');
}

export function randomSecret(prefix = ''): string {
  return prefix + randomBytes(32).toString('base64url');
}

export function newToken(): string {
  return randomSecret(TOKEN_PREFIX);
}

export function sameEmail(a: unknown, b: unknown): boolean {
  return (
    typeof a === 'string' &&
    typeof b === 'string' &&
    a.trim().toLowerCase() === b.trim().toLowerCase()
  );
}

export function bearerToken(header: string | undefined): string | null {
  if (!header) return null;
  const match = /^Bearer\s+(\S+)\s*$/i.exec(header);
  return match ? match[1] : null;
}

// The profile behind a grant, re-read on every request so a lapsed
// subscription or deleted account takes effect at once. The grant names a
// username; it only counts while that username still has the email the grant
// was issued to, in case the account was deleted and the name reused.
export async function loadUser(db: Firestore, userId: string, email: unknown): Promise<AllimUser | null> {
  const snap = await db.collection('users').doc(userId).get();
  const profile = snap.data();
  if (!profile || !sameEmail(profile.email, email)) return null;
  return {
    userId,
    email: profile.email,
    name: typeof profile.name === 'string' && profile.name ? profile.name : userId,
    isPremium: profile.isSubscribed === true || profile.adminSubscribed === true,
  };
}

// The user behind a token, or null when it is unknown, expired, revoked, or no
// longer matches its account.
export async function resolveUser(
  db: Firestore,
  authorization: string | undefined,
): Promise<AllimUser | null> {
  const token = bearerToken(authorization);
  if (!token) return null;
  const now = Date.now() / 1000;

  if (token.startsWith(ACCESS_TOKEN_PREFIX)) {
    const grant = (await db.collection(OAUTH_TOKENS_COLLECTION).doc(hashToken(token)).get()).data();
    if (!grant || grant.kind !== 'access' || !(grant.expiresAt > now) || typeof grant.userId !== 'string') {
      return null;
    }
    return loadUser(db, grant.userId, grant.email);
  }

  if (token.startsWith(TOKEN_PREFIX)) {
    const tokenRef = db.collection(TOKENS_COLLECTION).doc(hashToken(token));
    const grant = (await tokenRef.get()).data();
    if (!grant || grant.revoked === true || typeof grant.userId !== 'string') return null;
    const user = await loadUser(db, grant.userId, grant.email);
    // Best effort, and only once an hour, so it costs almost nothing.
    const lastUsed = typeof grant.lastUsedAt === 'number' ? grant.lastUsedAt : 0;
    if (user && now - lastUsed > 3600) tokenRef.update({ lastUsedAt: now }).catch(() => {});
    return user;
  }

  return null;
}
