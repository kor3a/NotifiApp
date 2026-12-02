// ---------------------------------------------------------------------------
// OAuth 2.1 authorization server, so anyone can connect their own Allim
// account from Claude's connector directory (MCP authorization spec).
//
//   1. Claude calls the MCP endpoint without a token and gets a 401 naming
//      /.well-known/oauth-protected-resource, which names this server as the
//      authorization server; /.well-known/oauth-authorization-server lists
//      the endpoints below.
//   2. Claude registers itself at /oauth/register (Dynamic Client
//      Registration). Only redirect URIs in config.ts are accepted.
//   3. The user's browser opens /oauth/authorize: a page where they sign in
//      with Firebase Auth (as in the apps) and approve access. The page posts
//      the Firebase ID token back; the server verifies it, finds the Allim
//      account by its email, and sends the browser back with a one-time code.
//   4. Claude trades the code (with its PKCE verifier) at /oauth/token for a
//      1-hour access token and a 90-day refresh token. Refresh tokens rotate
//      on every use; replaying an old one revokes the whole grant.
//
// Every secret (request IDs, codes, tokens, client secrets) is stored only as
// a SHA-256 hash. Documents carry `expireAt` for a Firestore TTL policy.
// ---------------------------------------------------------------------------
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { Timestamp, type Firestore } from 'firebase-admin/firestore';
import {
  ACCESS_TOKEN_PREFIX,
  OAUTH_TOKENS_COLLECTION,
  REFRESH_TOKEN_PREFIX,
  hashToken,
  loadUser,
  randomSecret,
  sameEmail,
} from './auth';
import {
  ACCESS_TOKEN_SECONDS,
  AUTH_CODE_SECONDS,
  AUTH_REQUEST_SECONDS,
  DOCS_URL,
  REFRESH_TOKEN_SECONDS,
  SCOPE,
} from './config';
import { renderAuthorizePage, renderErrorPage } from './page';

const CLIENTS = 'mcp_oauth_clients';
const REQUESTS = 'mcp_oauth_requests';
const CODES = 'mcp_oauth_codes';
const TOKENS = OAUTH_TOKENS_COLLECTION;
// How long a just-rotated refresh token may be replayed (a client retrying a
// request whose response it lost) before replay counts as theft.
const REFRESH_REPLAY_GRACE_SECONDS = 120;

export interface IdTokenClaims {
  email?: string;
  email_verified?: boolean;
  firebase?: { sign_in_provider?: string };
}
export type IdTokenVerifier = (idToken: string) => Promise<IdTokenClaims>;

export interface OAuthOptions {
  baseUrl: string;
  verifyIdToken: IdTokenVerifier;
  allowedRedirectUris: string[];
  allowedRedirectPatterns?: RegExp[];
  firebaseWebConfig: Record<string, string>;
  appleSignIn: boolean;
}

export interface HttpResult {
  status: number;
  headers?: Record<string, string>;
  json?: unknown;
  html?: string;
}

class OAuthError extends Error {
  constructor(
    readonly code: string,
    message: string,
    readonly status = 400,
  ) {
    super(message);
  }
}

const now = () => Date.now() / 1000;
const expireAt = (seconds: number) => Timestamp.fromMillis((now() + seconds) * 1000);
const s256 = (verifier: string) => createHash('sha256').update(verifier).digest('base64url');

function safeEqual(a: string, b: string): boolean {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

function str(value: unknown): string | undefined {
  return typeof value === 'string' && value.length > 0 ? value : undefined;
}

function isLoopback(url: URL): boolean {
  return url.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
}

// A loopback redirect matches whatever port the app on the user's computer
// picked this time (RFC 8252 §7.3); every other redirect must match exactly.
function redirectMatches(registered: string, requested: string): boolean {
  if (registered === requested) return true;
  try {
    const a = new URL(registered);
    const b = new URL(requested);
    return isLoopback(a) && isLoopback(b) && a.hostname === b.hostname && a.pathname === b.pathname && a.search === b.search;
  } catch {
    return false;
  }
}

function json(status: number, body: unknown, headers: Record<string, string> = {}): HttpResult {
  return { status, json: body, headers: { 'Cache-Control': 'no-store', ...headers } };
}

function oauthError(err: OAuthError): HttpResult {
  return json(err.status, { error: err.code, error_description: err.message });
}

export class OAuthServer {
  constructor(
    private readonly db: Firestore,
    private readonly opts: OAuthOptions,
  ) {}

  get resourceUrl(): string {
    return `${this.opts.baseUrl}/mcp`;
  }

  get resourceMetadataUrl(): string {
    return `${this.opts.baseUrl}/.well-known/oauth-protected-resource/mcp`;
  }

  // ─── Routing ──────────────────────────────────────────────────────────────

  /** The response for an OAuth path, or null when the path isn't one. */
  async route(method: string, path: string, query: URLSearchParams, body: unknown, authorization?: string): Promise<HttpResult | null> {
    const form = (body && typeof body === 'object' ? body : {}) as Record<string, unknown>;
    try {
      if (path === '/.well-known/oauth-protected-resource' || path.startsWith('/.well-known/oauth-protected-resource/')) {
        return method === 'GET' ? json(200, this.protectedResourceMetadata(), { 'Cache-Control': 'public, max-age=3600' }) : null;
      }
      if (path === '/.well-known/oauth-authorization-server' || path.startsWith('/.well-known/oauth-authorization-server/')) {
        return method === 'GET' ? json(200, this.authorizationServerMetadata(), { 'Cache-Control': 'public, max-age=3600' }) : null;
      }
      if (path === '/oauth/register' && method === 'POST') return await this.register(form);
      if (path === '/oauth/authorize' && method === 'GET') return await this.authorizePage(query);
      if (path === '/oauth/authorize' && method === 'POST') return await this.decide(form);
      if (path === '/oauth/token' && method === 'POST') return await this.token(form, authorization);
      if (path === '/oauth/revoke' && method === 'POST') return await this.revoke(form, authorization);
    } catch (err) {
      if (err instanceof OAuthError) return oauthError(err);
      throw err;
    }
    return null;
  }

  // ─── Discovery ────────────────────────────────────────────────────────────

  protectedResourceMetadata() {
    return {
      resource: this.resourceUrl,
      authorization_servers: [this.opts.baseUrl],
      scopes_supported: [SCOPE],
      bearer_methods_supported: ['header'],
      resource_name: 'Allim',
      resource_documentation: DOCS_URL,
    };
  }

  authorizationServerMetadata() {
    const base = this.opts.baseUrl;
    return {
      issuer: base,
      authorization_endpoint: `${base}/oauth/authorize`,
      token_endpoint: `${base}/oauth/token`,
      registration_endpoint: `${base}/oauth/register`,
      revocation_endpoint: `${base}/oauth/revoke`,
      response_types_supported: ['code'],
      grant_types_supported: ['authorization_code', 'refresh_token'],
      code_challenge_methods_supported: ['S256'],
      token_endpoint_auth_methods_supported: ['none', 'client_secret_post', 'client_secret_basic'],
      revocation_endpoint_auth_methods_supported: ['none', 'client_secret_post', 'client_secret_basic'],
      scopes_supported: [SCOPE],
      authorization_response_iss_parameter_supported: true,
      service_documentation: DOCS_URL,
    };
  }

  // ─── Registration (RFC 7591) ──────────────────────────────────────────────

  isAllowedRedirect(uri: string): boolean {
    let url: URL;
    try {
      url = new URL(uri);
    } catch {
      return false;
    }
    if (url.hash) return false;
    return (
      this.opts.allowedRedirectUris.includes(uri) ||
      (this.opts.allowedRedirectPatterns ?? []).some(pattern => pattern.test(uri)) ||
      isLoopback(url)
    );
  }

  private async register(body: Record<string, unknown>): Promise<HttpResult> {
    const redirectUris = body.redirect_uris;
    if (!Array.isArray(redirectUris) || redirectUris.length === 0 || !redirectUris.every(u => typeof u === 'string')) {
      throw new OAuthError('invalid_redirect_uri', 'redirect_uris must be a non-empty array of URLs.');
    }
    const refused = (redirectUris as string[]).filter(u => !this.isAllowedRedirect(u));
    if (refused.length > 0) {
      throw new OAuthError('invalid_redirect_uri', `Redirect URI not allowed for Allim: ${refused.join(', ')}`);
    }
    const authMethod = str(body.token_endpoint_auth_method) ?? 'none';
    if (!['none', 'client_secret_post', 'client_secret_basic'].includes(authMethod)) {
      throw new OAuthError('invalid_client_metadata', `Unsupported token_endpoint_auth_method: ${authMethod}`);
    }
    const grantTypes = Array.isArray(body.grant_types) ? (body.grant_types as unknown[]) : ['authorization_code', 'refresh_token'];
    if (grantTypes.some(g => g !== 'authorization_code' && g !== 'refresh_token')) {
      throw new OAuthError('invalid_client_metadata', 'Only authorization_code and refresh_token grants are supported.');
    }
    const clientName = (str(body.client_name) ?? 'An unnamed app').slice(0, 100);

    const clientId = randomBytes(16).toString('hex');
    const issuedAt = Math.floor(now());
    const record: Record<string, unknown> = {
      clientName,
      redirectUris,
      grantTypes,
      authMethod,
      createdAt: issuedAt,
    };
    const response: Record<string, unknown> = {
      client_id: clientId,
      client_id_issued_at: issuedAt,
      client_name: clientName,
      redirect_uris: redirectUris,
      grant_types: grantTypes,
      response_types: ['code'],
      token_endpoint_auth_method: authMethod,
      scope: SCOPE,
    };
    if (authMethod !== 'none') {
      const secret = randomSecret();
      record.secretHash = hashToken(secret);
      response.client_secret = secret;
      response.client_secret_expires_at = 0;
    }
    await this.db.collection(CLIENTS).doc(clientId).set(record);
    return json(201, response);
  }

  private async client(clientId: string | undefined) {
    if (!clientId) return null;
    const snap = await this.db.collection(CLIENTS).doc(clientId).get();
    return snap.exists ? { id: snap.id, ...(snap.data() as { clientName: string; redirectUris: string[]; secretHash?: string }) } : null;
  }

  // Client authentication at the token and revocation endpoints: none for
  // public clients, client_secret_post or client_secret_basic otherwise.
  private async authenticateClient(form: Record<string, unknown>, authorization?: string) {
    let clientId = str(form.client_id);
    let secret = str(form.client_secret);
    const basic = authorization && /^Basic\s+(\S+)$/i.exec(authorization);
    if (basic) {
      const [id, pass] = Buffer.from(basic[1], 'base64').toString('utf8').split(':');
      clientId = decodeURIComponent(id ?? '');
      secret = decodeURIComponent(pass ?? '');
    }
    const client = await this.client(clientId);
    if (!client) throw new OAuthError('invalid_client', 'Unknown client.', 401);
    if (client.secretHash && (!secret || !safeEqual(hashToken(secret), client.secretHash))) {
      throw new OAuthError('invalid_client', 'Client authentication failed.', 401);
    }
    return client;
  }

  // ─── Authorization ────────────────────────────────────────────────────────

  private resourceOk(resource: string | undefined): boolean {
    if (!resource) return true;
    const trimmed = resource.replace(/\/+$/, '');
    return trimmed === this.resourceUrl || trimmed === this.opts.baseUrl;
  }

  private errorRedirect(redirectUri: string, error: string, description: string, state?: string): string {
    const url = new URL(redirectUri);
    url.searchParams.set('error', error);
    url.searchParams.set('error_description', description);
    if (state) url.searchParams.set('state', state);
    url.searchParams.set('iss', this.opts.baseUrl);
    return url.toString();
  }

  private async authorizePage(query: URLSearchParams): Promise<HttpResult> {
    const page = (status: number, title: string, message: string): HttpResult => ({
      status,
      html: renderErrorPage(title, message),
    });

    // Until the client and redirect are known good, errors are shown here
    // rather than sent anywhere (RFC 6749 §4.1.2.1).
    const client = await this.client(query.get('client_id') ?? undefined);
    if (!client) {
      return page(400, 'Unknown app', 'The app that sent you here is not registered with Allim. Go back and try connecting again.');
    }
    const requested = query.get('redirect_uri') ?? undefined;
    const redirectUri = requested ?? (client.redirectUris.length === 1 ? client.redirectUris[0] : undefined);
    if (!redirectUri || !client.redirectUris.some(r => redirectMatches(r, redirectUri))) {
      return page(400, 'Invalid request', 'This sign-in link does not match the app it claims to be from.');
    }

    const state = query.get('state') ?? undefined;
    const fail = (error: string, description: string): HttpResult => ({
      status: 302,
      headers: { Location: this.errorRedirect(redirectUri, error, description, state) },
    });
    if (query.get('response_type') !== 'code') return fail('unsupported_response_type', 'Only response_type=code is supported.');
    const challenge = query.get('code_challenge');
    if (!challenge || !/^[A-Za-z0-9_-]{43}$/.test(challenge)) return fail('invalid_request', 'A PKCE code_challenge is required.');
    if ((query.get('code_challenge_method') ?? 'plain') !== 'S256') {
      return fail('invalid_request', 'code_challenge_method must be S256.');
    }
    const resource = query.get('resource') ?? undefined;
    if (!this.resourceOk(resource)) return fail('invalid_target', `Unknown resource: ${resource}`);

    const requestId = randomSecret();
    await this.db.collection(REQUESTS).doc(hashToken(requestId)).set({
      clientId: client.id,
      redirectUri,
      codeChallenge: challenge,
      state: state ?? null,
      resource: resource ?? null,
      expiresAt: now() + AUTH_REQUEST_SECONDS,
      expireAt: expireAt(AUTH_REQUEST_SECONDS),
    });

    const redirect = new URL(redirectUri);
    return {
      status: 200,
      html: renderAuthorizePage({
        requestId,
        clientName: client.clientName,
        clientHost: isLoopback(redirect) ? null : redirect.host,
        firebaseConfig: this.opts.firebaseWebConfig,
        appleSignIn: this.opts.appleSignIn,
      }),
    };
  }

  private async findUserId(email: string): Promise<string> {
    const users = this.db.collection('users');
    let snap = await users.where('email', '==', email).limit(2).get();
    if (snap.empty && email !== email.toLowerCase()) {
      snap = await users.where('email', '==', email.toLowerCase()).limit(2).get();
    }
    if (snap.empty) {
      throw new OAuthError('no_account', `No Allim account uses ${email}. Create one in the Allim app first, then try again.`, 403);
    }
    if (snap.size > 1) {
      throw new OAuthError('ambiguous_account', 'More than one Allim account uses this email. Please contact Allim support.', 409);
    }
    return snap.docs[0].id;
  }

  // The page's answer: approve (with the user's Firebase ID token) or deny.
  private async decide(form: Record<string, unknown>): Promise<HttpResult> {
    const requestId = str(form.request_id);
    const requestRef = requestId ? this.db.collection(REQUESTS).doc(hashToken(requestId)) : null;
    const request = requestRef ? (await requestRef.get()).data() : undefined;
    if (!requestRef || !request || !(request.expiresAt > now())) {
      throw new OAuthError('expired', 'This sign-in page has expired. Go back to the app and connect again.');
    }
    const state = request.state ?? undefined;

    if (form.approve !== true) {
      await requestRef.delete();
      return json(200, { redirect: this.errorRedirect(request.redirectUri, 'access_denied', 'The user declined access.', state) });
    }

    let claims: IdTokenClaims;
    try {
      claims = await this.opts.verifyIdToken(str(form.id_token) ?? '');
    } catch {
      throw new OAuthError('invalid_id_token', 'Your sign-in could not be verified. Please sign in again.', 401);
    }
    const email = claims.email?.trim();
    if (!email) throw new OAuthError('no_email', 'This sign-in has no email address, so it cannot be matched to an Allim account.', 403);
    // The apps refuse unverified email/password accounts; so does this.
    if (claims.firebase?.sign_in_provider === 'password' && claims.email_verified !== true) {
      throw new OAuthError('unverified', 'Please verify your email before signing in. Check your inbox for the verification link.', 403);
    }
    const userId = await this.findUserId(email);

    const code = randomSecret();
    const consumed = await this.db.runTransaction(async tx => {
      const fresh = await tx.get(requestRef);
      if (!fresh.exists) return false;
      tx.delete(requestRef);
      tx.set(this.db.collection(CODES).doc(hashToken(code)), {
        clientId: request.clientId,
        redirectUri: request.redirectUri,
        codeChallenge: request.codeChallenge,
        resource: request.resource,
        userId,
        email,
        grantId: randomBytes(16).toString('hex'),
        expiresAt: now() + AUTH_CODE_SECONDS,
        expireAt: expireAt(AUTH_CODE_SECONDS),
      });
      return true;
    });
    if (!consumed) throw new OAuthError('expired', 'This sign-in page was already used. Go back to the app and connect again.');

    const redirect = new URL(request.redirectUri);
    redirect.searchParams.set('code', code);
    if (state) redirect.searchParams.set('state', state);
    redirect.searchParams.set('iss', this.opts.baseUrl);
    return json(200, { redirect: redirect.toString() });
  }

  // ─── Tokens ───────────────────────────────────────────────────────────────

  private async issueTokens(grant: { grantId: string; clientId: string; userId: string; email: string }) {
    const access = randomSecret(ACCESS_TOKEN_PREFIX);
    const refresh = randomSecret(REFRESH_TOKEN_PREFIX);
    const t = now();
    const batch = this.db.batch();
    batch.set(this.db.collection(TOKENS).doc(hashToken(access)), {
      kind: 'access',
      ...grant,
      issuedAt: t,
      expiresAt: t + ACCESS_TOKEN_SECONDS,
      expireAt: expireAt(ACCESS_TOKEN_SECONDS),
    });
    batch.set(this.db.collection(TOKENS).doc(hashToken(refresh)), {
      kind: 'refresh',
      ...grant,
      issuedAt: t,
      expiresAt: t + REFRESH_TOKEN_SECONDS,
      expireAt: expireAt(REFRESH_TOKEN_SECONDS),
    });
    await batch.commit();
    return json(200, {
      access_token: access,
      token_type: 'Bearer',
      expires_in: ACCESS_TOKEN_SECONDS,
      refresh_token: refresh,
      scope: SCOPE,
    });
  }

  private async revokeGrant(grantId: string): Promise<void> {
    const snap = await this.db.collection(TOKENS).where('grantId', '==', grantId).get();
    const batch = this.db.batch();
    snap.docs.forEach(d => batch.delete(d.ref));
    if (!snap.empty) await batch.commit();
  }

  private async token(form: Record<string, unknown>, authorization?: string): Promise<HttpResult> {
    const client = await this.authenticateClient(form, authorization);
    const grantType = str(form.grant_type);

    if (grantType === 'authorization_code') {
      const code = str(form.code);
      const verifier = str(form.code_verifier);
      if (!code || !verifier) throw new OAuthError('invalid_request', 'code and code_verifier are required.');
      const ref = this.db.collection(CODES).doc(hashToken(code));
      // Single use: the code is deleted in the same transaction that reads it.
      const grant = await this.db.runTransaction(async tx => {
        const snap = await tx.get(ref);
        if (!snap.exists) return null;
        tx.delete(ref);
        return snap.data()!;
      });
      if (!grant || !(grant.expiresAt > now())) throw new OAuthError('invalid_grant', 'The authorization code is invalid or expired.');
      if (grant.clientId !== client.id) throw new OAuthError('invalid_grant', 'The code was issued to another client.');
      const redirectUri = str(form.redirect_uri);
      if (redirectUri && redirectUri !== grant.redirectUri) throw new OAuthError('invalid_grant', 'redirect_uri does not match.');
      if (!safeEqual(s256(verifier), grant.codeChallenge)) throw new OAuthError('invalid_grant', 'PKCE verification failed.');
      if (!this.resourceOk(str(form.resource))) throw new OAuthError('invalid_target', 'Unknown resource.');
      return this.issueTokens({ grantId: grant.grantId, clientId: client.id, userId: grant.userId, email: grant.email });
    }

    if (grantType === 'refresh_token') {
      const token = str(form.refresh_token);
      if (!token) throw new OAuthError('invalid_request', 'refresh_token is required.');
      const ref = this.db.collection(TOKENS).doc(hashToken(token));
      const t = now();
      const outcome = await this.db.runTransaction(async tx => {
        const snap = await tx.get(ref);
        const data = snap.data();
        if (!data || data.kind !== 'refresh') return { ok: false as const };
        if (typeof data.usedAt === 'number') return { ok: false as const, replayed: data };
        tx.update(ref, { usedAt: t });
        return { ok: true as const, data };
      });
      if (!outcome.ok) {
        // Replaying a rotated refresh token well after it was used means a
        // copy is in someone else's hands: end the whole grant.
        if (outcome.replayed && t - outcome.replayed.usedAt > REFRESH_REPLAY_GRACE_SECONDS) {
          await this.revokeGrant(outcome.replayed.grantId);
        }
        throw new OAuthError('invalid_grant', 'The refresh token is invalid or has already been used.');
      }
      const grant = outcome.data;
      if (grant.clientId !== client.id) throw new OAuthError('invalid_grant', 'The token was issued to another client.');
      if (!(grant.expiresAt > t)) throw new OAuthError('invalid_grant', 'The refresh token has expired.');
      // The account must still exist with the same email.
      const user = await loadUser(this.db, grant.userId, grant.email);
      if (!user || !sameEmail(user.email, grant.email)) {
        await this.revokeGrant(grant.grantId);
        throw new OAuthError('invalid_grant', 'The Allim account behind this token no longer exists.');
      }
      return this.issueTokens({ grantId: grant.grantId, clientId: client.id, userId: grant.userId, email: grant.email });
    }

    throw new OAuthError('unsupported_grant_type', `Unsupported grant_type: ${grantType ?? '(none)'}`);
  }

  // RFC 7009: revoking either token ends the whole grant (the connection).
  private async revoke(form: Record<string, unknown>, authorization?: string): Promise<HttpResult> {
    const client = await this.authenticateClient(form, authorization);
    const token = str(form.token);
    if (token) {
      const data = (await this.db.collection(TOKENS).doc(hashToken(token)).get()).data();
      if (data && data.clientId === client.id) await this.revokeGrant(data.grantId);
    }
    return json(200, {});
  }
}
