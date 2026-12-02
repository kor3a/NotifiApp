// ---------------------------------------------------------------------------
// One HTTP request in, one response out.
//
//   /.well-known/*, /oauth/*   the OAuth authorization server (oauth.ts)
//   /health                    liveness check, no token needed
//   anything else (POST)       the MCP endpoint; /mcp is the canonical path
//
// MCP is stateless Streamable HTTP: every POST is self-contained, carries its
// own bearer token, and gets a fresh server bound to that user. Nothing is
// kept between requests, so any number of instances can serve one
// conversation. GET (a standing event stream) isn't offered, which the MCP
// spec allows; clients then use plain request/response.
// ---------------------------------------------------------------------------
import type { IncomingMessage, ServerResponse } from 'node:http';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import type { Firestore } from 'firebase-admin/firestore';
import { resolveUser } from './auth';
import { AllimData } from './data';
import { OAuthServer, type HttpResult, type OAuthOptions } from './oauth';
import { PAGE_HEADERS } from './page';
import { buildServer, SERVER_VERSION } from './server';

export type PhotoDeleter = (urls: string[]) => Promise<void>;

export interface HandlerOptions extends OAuthOptions {
  deletePhotos?: PhotoDeleter;
}

// Browser-based MCP clients (the MCP Inspector, web apps) call discovery, the
// token endpoint and MCP itself from another origin. None of these use cookies,
// so allowing any origin exposes nothing. The sign-in page is same-origin only.
const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Authorization, Content-Type, Mcp-Protocol-Version, Mcp-Session-Id, Last-Event-ID',
  'Access-Control-Expose-Headers': 'WWW-Authenticate, Mcp-Session-Id',
  'Access-Control-Max-Age': '86400',
};

function send(res: ServerResponse, result: HttpResult, cors: boolean): void {
  const headers: Record<string, string> = { ...(cors ? CORS_HEADERS : {}), ...result.headers };
  if (result.html !== undefined) {
    res.writeHead(result.status, { ...PAGE_HEADERS, ...headers });
    res.end(result.html);
  } else if (result.json !== undefined) {
    res.writeHead(result.status, { 'Content-Type': 'application/json', ...headers });
    res.end(JSON.stringify(result.json));
  } else {
    res.writeHead(result.status, headers);
    res.end();
  }
}

function jsonRpcError(res: ServerResponse, status: number, message: string, headers: Record<string, string> = {}) {
  send(res, { status, headers, json: { jsonrpc: '2.0', error: { code: -32000, message }, id: null } }, true);
}

export function createMcpHandler(db: Firestore, options: HandlerOptions) {
  const oauth = new OAuthServer(db, options);

  return async (req: IncomingMessage, res: ServerResponse, parsedBody: unknown): Promise<void> => {
    const url = new URL(req.url ?? '/', 'http://localhost');
    const path = url.pathname.replace(/\/+$/, '') || '/';
    const method = req.method ?? 'GET';

    if (method === 'OPTIONS') {
      send(res, { status: 204 }, true);
      return;
    }
    if (method === 'GET' && path.endsWith('/health')) {
      send(res, { status: 200, json: { ok: true, version: SERVER_VERSION } }, true);
      return;
    }

    try {
      const result = await oauth.route(method, path, url.searchParams, parsedBody, req.headers.authorization);
      if (result) {
        send(res, result, !result.html);
        return;
      }
    } catch (err) {
      console.error('allim-mcp: oauth request failed', err);
      send(res, { status: 500, json: { error: 'server_error', error_description: 'Something went wrong. Please try again.' } }, true);
      return;
    }

    // The token normally arrives as `Authorization: Bearer`. A URL ending in
    // /k/<token> is accepted too, for personal access tokens in clients that
    // can't set headers. That puts the token in request logs, so it is for
    // personal testing only.
    const pathToken = /\/k\/([A-Za-z0-9_-]+)$/.exec(path)?.[1];
    const authorization = req.headers.authorization ?? (pathToken ? `Bearer ${pathToken}` : undefined);

    let user;
    try {
      user = await resolveUser(db, authorization);
    } catch (err) {
      console.error('allim-mcp: token lookup failed', err);
      jsonRpcError(res, 503, 'Allim is temporarily unavailable.');
      return;
    }
    if (!user) {
      // Points the client at the OAuth discovery document (RFC 9728), which
      // is how Claude knows to show "Connect" and sign the user in.
      jsonRpcError(res, 401, 'Sign in to Allim to continue.', {
        'WWW-Authenticate': `Bearer resource_metadata="${oauth.resourceMetadataUrl}"`,
      });
      return;
    }

    if (method !== 'POST') {
      jsonRpcError(res, 405, 'Method not allowed.', { Allow: 'POST' });
      return;
    }

    const server = buildServer(new AllimData(db, user, options.deletePhotos));
    const transport = new StreamableHTTPServerTransport({
      sessionIdGenerator: undefined,
      enableJsonResponse: true,
    });
    res.on('close', () => {
      transport.close().catch(() => {});
      server.close().catch(() => {});
    });
    for (const [name, value] of Object.entries(CORS_HEADERS)) res.setHeader(name, value);
    try {
      await server.connect(transport);
      await transport.handleRequest(req, res, parsedBody);
    } catch (err) {
      console.error('allim-mcp: request failed', err);
      if (!res.headersSent) jsonRpcError(res, 500, 'Internal server error.');
    }
  };
}
