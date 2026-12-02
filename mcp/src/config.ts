// ---------------------------------------------------------------------------
// Deployment settings.
// ---------------------------------------------------------------------------

// The server's public address: the OAuth issuer, and the base of every URL in
// the discovery documents. OAuth clients look for those documents at the
// domain root (/.well-known/...), which the cloudfunctions.net/mcp URL can't
// serve, so this is the function's Cloud Run URL. Override with
// ALLIM_MCP_PUBLIC_URL, e.g. once a custom domain such as mcp.nearbuyallim.com
// points at the function.
export const PUBLIC_URL = (process.env.ALLIM_MCP_PUBLIC_URL ?? 'https://mcp-tcn5kjzjdq-uc.a.run.app').replace(/\/+$/, '');

// The Firebase web client config the sign-in page uses: the same public values
// as website/src/app/firebase.ts. These identify the project; they are not
// secrets (Firebase Auth checks passwords, and the server verifies the result).
export const FIREBASE_WEB_CONFIG = {
  apiKey: 'AIzaSyASp2GRow0A5_bDJrJbzURuG_VS2YstkpA',
  authDomain: 'georeminder-pilot.firebaseapp.com',
  projectId: 'georeminder-pilot',
};

// Sign in with Apple on the web needs an Apple Services ID and key configured
// in Firebase Auth (SOCIAL_LOGIN_SETUP.md). Turn this on once that is done.
export const APPLE_SIGN_IN_ENABLED = process.env.ALLIM_MCP_APPLE_SIGN_IN === 'true';

// Where an authorization may send its code. Clients register themselves
// (Dynamic Client Registration), so this list is what stops a stranger from
// registering a look-alike app that collects Allim logins. Loopback addresses
// (any port) are allowed for apps on the user's own computer, such as Claude
// Code and the MCP Inspector, per RFC 8252.
export const ALLOWED_REDIRECT_URIS = [
  // Claude
  'https://claude.ai/api/mcp/auth_callback',
  'https://claude.com/api/mcp/auth_callback',
  // Muse (Meta AI agents)
  'https://agent.meta.ai/api/hatch/oauth/callback',
  // ChatGPT, when the server returns `iss` (RFC 9207), which this one does
  'https://chatgpt.com/connector_platform_oauth_redirect',
  // Grok (grok.com custom connectors); the trailing slash is part of it
  'https://grok.com/connectors-oauth-exchange-code/',
];

// Callbacks that carry a per-connection ID, matched whole. ChatGPT uses
// https://chatgpt.com/connector/oauth/{callback_id} for servers that don't
// return `iss`; allowed too in case it is ever chosen for this one.
export const ALLOWED_REDIRECT_PATTERNS = [/^https:\/\/chatgpt\.com\/connector\/oauth\/[A-Za-z0-9_-]{1,128}$/];

export const DOCS_URL = 'https://nearbuyallim.com';

export const ACCESS_TOKEN_SECONDS = 60 * 60;
export const REFRESH_TOKEN_SECONDS = 90 * 24 * 60 * 60;
export const AUTH_REQUEST_SECONDS = 15 * 60;
export const AUTH_CODE_SECONDS = 5 * 60;
export const SCOPE = 'allim';
