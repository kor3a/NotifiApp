// End-to-end tests: a real MCP client talks to the server over HTTP, and the
// server reads and writes the Firestore emulator. Run with `npm test`.
import { after, before, beforeEach, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { UnauthorizedError } from '@modelcontextprotocol/sdk/client/auth.js';
import { createHash, randomBytes } from 'node:crypto';
import { initializeApp } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import authModule from '../lib/auth.js';
import devServer from '../lib/dev-server.js';

const { hashToken, newToken } = authModule;
const PORT = 8799;
const URL_ = new URL(`http://127.0.0.1:${PORT}/mcp`);

assert.ok(process.env.FIRESTORE_EMULATOR_HOST, 'Run through `npm test` so the Firestore emulator is used.');
initializeApp({ projectId: 'demo-allim-mcp' });
const db = getFirestore();

let httpServer;
let aliceToken;

async function wipe() {
  for (const name of [
    'users', 'user_stores', 'reminders', 'reminder_history', 'recipes', 'mcp_tokens',
    'mcp_oauth_clients', 'mcp_oauth_requests', 'mcp_oauth_codes', 'mcp_oauth_tokens',
  ]) {
    const snap = await db.collection(name).get();
    await Promise.all(snap.docs.map(d => d.ref.delete()));
  }
}

async function issueToken(userId, email) {
  const token = newToken();
  await db.collection('mcp_tokens').doc(hashToken(token)).set({ userId, email, createdAt: 1, revoked: false });
  return token;
}

async function seed() {
  await db.doc('users/alice').set({ userId: 'alice', email: 'alice@example.com', name: 'Alice' });
  await db.doc('users/bob').set({ userId: 'bob', email: 'bob@example.com', name: 'Bob' });

  await db.doc('user_stores/alice-costco').set({
    userId: 'alice', userEmail: 'alice@example.com', storeId: 'costco', storeName: 'Costco', permission: 'owner', sortOrder: 0,
  });
  await db.doc('user_stores/alice-target').set({
    userId: 'alice', userEmail: 'alice@example.com', storeId: 'target', storeName: 'Target', sortOrder: 1, smartCategoryEnabled: true,
  });
  // Bob's own store, shared with Alice view-only.
  await db.doc('user_stores/bob-market').set({
    userId: 'bob', userEmail: 'bob@example.com', storeId: 'market', storeName: 'Market', permission: 'owner', sortOrder: 0,
  });
  await db.doc('user_stores/alice-market-share').set({
    userId: 'alice', userEmail: 'alice@example.com', storeId: 'market', storeName: 'Market', permission: 'view',
    sourceUserStoreId: 'bob-market', sharedFrom: 'bob', sharedFromName: 'Bob', sortOrder: 2,
  });
  // Bob's private store, never shared.
  await db.doc('user_stores/bob-private').set({
    userId: 'bob', userEmail: 'bob@example.com', storeId: 'pharmacy', storeName: 'Pharmacy', permission: 'owner',
  });

  await db.doc('reminders/milk').set({ title: 'Milk', isDone: true, userStoreId: 'alice-costco', order: 0, sortOrder: 0, createdAt: 1 });
  await db.doc('reminders/eggs').set({ title: 'Eggs', isDone: false, userStoreId: 'alice-costco', order: 1, sortOrder: 1, createdAt: 1 });
  await db.doc('reminders/bread').set({ title: 'Bread', isDone: false, userStoreId: 'bob-market', order: 0, createdAt: 1 });
  await db.doc('reminders/secret').set({ title: 'Secret', isDone: false, userStoreId: 'bob-private', order: 0, createdAt: 1 });
  // One shared reminder, copied into two stores and linked by sharedReminderId.
  await db.doc('reminders/soap-alice').set({ title: 'Soap', isDone: false, userStoreId: 'alice-target', sharedReminderId: 'soap', order: 0, createdAt: 1 });
  await db.doc('reminders/soap-bob').set({ title: 'Soap', isDone: false, userStoreId: 'bob-private', sharedReminderId: 'soap', order: 1, createdAt: 1 });

  aliceToken = await issueToken('alice', 'alice@example.com');
}

async function connect(token) {
  const client = new Client({ name: 'allim-test', version: '1.0.0' });
  await client.connect(
    new StreamableHTTPClientTransport(URL_, { requestInit: { headers: { Authorization: `Bearer ${token}` } } }),
  );
  return client;
}

async function call(client, name, args = {}) {
  const result = await client.callTool({ name, arguments: args });
  const text = result.content[0].text;
  return { isError: result.isError === true, text, data: result.isError ? null : JSON.parse(text) };
}

// Stands in for Firebase Auth: "test:<email>[:unverified]" is a valid ID token.
async function verifyIdToken(token) {
  const match = /^test:([^:]+)(:unverified)?$/.exec(token);
  if (!match) throw new Error('bad token');
  return { email: match[1], email_verified: !match[2], firebase: { sign_in_provider: 'password' } };
}

before(async () => {
  httpServer = await devServer.startDevServer(PORT, { verifyIdToken });
});
after(() => httpServer.close());
beforeEach(async () => {
  await wipe();
  await seed();
});

describe('auth', () => {
  test('rejects a request without a token', async () => {
    const res = await fetch(URL_, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
    assert.equal(res.status, 401);
    assert.equal(
      res.headers.get('www-authenticate'),
      `Bearer resource_metadata="http://127.0.0.1:${PORT}/.well-known/oauth-protected-resource/mcp"`,
    );
  });

  test('rejects an unknown token and a revoked one', async () => {
    await assert.rejects(connect(newToken()));
    await db.doc(`mcp_tokens/${hashToken(aliceToken)}`).update({ revoked: true });
    await assert.rejects(connect(aliceToken));
  });

  test('rejects a token whose username now belongs to another email', async () => {
    await db.doc('users/alice').update({ email: 'someone-else@example.com' });
    await assert.rejects(connect(aliceToken));
  });

  test('accepts the token in a /k/<token> URL', async () => {
    const client = new Client({ name: 'allim-test', version: '1.0.0' });
    await client.connect(new StreamableHTTPClientTransport(new URL(`${URL_}/k/${aliceToken}`)));
    const { data } = await call(client, 'list_stores');
    assert.equal(data.stores.length, 3);
    await client.close();
    await assert.rejects(
      new Client({ name: 't', version: '1' }).connect(new StreamableHTTPClientTransport(new URL(`${URL_}/k/${newToken()}`))),
    );
  });

  test('health check needs no token', async () => {
    const res = await fetch(`http://127.0.0.1:${PORT}/mcp/health`);
    assert.equal(res.status, 200);
  });
});

describe('tools', () => {
  test('every tool has a title and a read-only or destructive hint', async () => {
    const client = await connect(aliceToken);
    const { tools } = await client.listTools();
    assert.equal(tools.length, 11);
    for (const tool of tools) {
      assert.ok(tool.annotations?.title || tool.title, `${tool.name} has no title`);
      assert.ok(
        tool.annotations?.readOnlyHint === true || typeof tool.annotations?.destructiveHint === 'boolean',
        `${tool.name} lacks readOnlyHint/destructiveHint`,
      );
    }
    const destructive = tools.filter(t => t.annotations?.destructiveHint === true).map(t => t.name).sort();
    assert.deepEqual(destructive, ['clear_checked_items', 'remove_items']);
    await client.close();
  });

  test('list_stores shows only the caller\'s stores, with counts and permissions', async () => {
    const client = await connect(aliceToken);
    const { data } = await call(client, 'list_stores');
    assert.deepEqual(data.stores.map(s => s.name), ['Costco', 'Target', 'Market']);
    const [costco, target, market] = data.stores;
    assert.equal(costco.itemsToGet, 1);
    assert.equal(target.smartCategory, true);
    assert.equal(market.permission, 'view');
    assert.equal(market.sharedBy, 'Bob');
    assert.equal(market.itemsToGet, 1, 'a shared store counts the owner\'s reminders');
    await client.close();
  });

  test('add_items adds new items, puts back checked ones, and skips duplicates', async () => {
    const client = await connect(aliceToken);
    const { data } = await call(client, 'add_items', {
      store: 'costco',
      items: [{ title: 'milk' }, { title: 'Eggs' }, { title: 'Bananas', quantity: 6, category: 'Produce' }, { title: 'bananas' }],
    });
    assert.deepEqual(data.added.map(i => i.title), ['Bananas']);
    assert.deepEqual(data.putBack.map(i => i.title), ['Milk']);
    assert.deepEqual(data.alreadyOnList, ['Eggs']);

    const milk = (await db.doc('reminders/milk').get()).data();
    assert.equal(milk.isDone, false);
    const banana = (await db.doc(`reminders/${data.added[0].itemId}`).get()).data();
    assert.equal(typeof banana.createdAt, 'number', 'iOS needs epoch seconds');
    assert.equal(banana.order, 2);
    assert.equal(banana.sortOrder, 2);
    assert.equal(banana.quantity, 6);
    assert.equal(banana.category, 'Produce');
    assert.equal(banana.userStoreId, 'alice-costco');
    assert.equal(banana.isShared, false);
    await client.close();
  });

  test('a view-only share can be read but not changed', async () => {
    const client = await connect(aliceToken);
    const read = await call(client, 'get_items', { store: 'Market' });
    assert.deepEqual(read.data.items.map(i => i.title), ['Bread']);

    const write = await call(client, 'add_items', { store: 'Market', items: [{ title: 'Jam' }] });
    assert.equal(write.isError, true);
    assert.match(write.text, /view-only/);
    const check = await call(client, 'check_off_items', { item_ids: ['bread'] });
    assert.equal(check.isError, true);
    assert.equal((await db.doc('reminders/bread').get()).data().isDone, false);
    await client.close();
  });

  test('items in other people\'s stores are invisible', async () => {
    const client = await connect(aliceToken);
    for (const [tool, args] of [
      ['check_off_items', { item_ids: ['secret'] }],
      ['remove_items', { item_ids: ['secret'] }],
      ['update_item', { item_id: 'secret', title: 'Hacked' }],
    ]) {
      const result = await call(client, tool, args);
      assert.equal(result.isError, true, tool);
      assert.match(result.text, /No item with ID secret/);
    }
    assert.equal((await db.doc('reminders/secret').get()).data().title, 'Secret');
    const missing = await call(client, 'get_items', { store: 'Pharmacy' });
    assert.equal(missing.isError, true);
    await client.close();
  });

  test('check_off_items stamps who checked it and updates linked shared copies', async () => {
    const client = await connect(aliceToken);
    const { data } = await call(client, 'check_off_items', { item_ids: ['soap-alice'] });
    assert.equal(data.items[0].checked, true);
    for (const id of ['soap-alice', 'soap-bob']) {
      const soap = (await db.doc(`reminders/${id}`).get()).data();
      assert.equal(soap.isDone, true, id);
      assert.equal(soap.checkedOffBy, 'Alice');
      assert.equal(soap.lastEditedById, 'alice');
    }
    await call(client, 'check_off_items', { item_ids: ['soap-alice'], checked: false });
    const soap = (await db.doc('reminders/soap-bob').get()).data();
    assert.equal(soap.isDone, false);
    assert.equal(soap.checkedOffBy, undefined);
    await client.close();
  });

  test('update_item edits fields; out of stock keeps the item on the list', async () => {
    const client = await connect(aliceToken);
    const { data } = await call(client, 'update_item', { item_id: 'milk', title: 'Oat milk', quantity: 2, out_of_stock: true });
    assert.equal(data.item.title, 'Oat milk');
    assert.equal(data.item.quantity, 2);
    assert.equal(data.item.outOfStock, true);
    assert.equal(data.item.checked, false);
    await client.close();
  });

  test('removing a checked item keeps it in history; clear_checked_items clears the rest', async () => {
    const client = await connect(aliceToken);
    await call(client, 'check_off_items', { item_ids: ['eggs'] });
    const removed = await call(client, 'remove_items', { item_ids: ['eggs'] });
    assert.deepEqual(removed.data.removed, ['Eggs']);
    const history = await db.collection('reminder_history').get();
    assert.equal(history.size, 1);
    const entry = history.docs[0].data();
    assert.equal(entry.title, 'Eggs');
    assert.equal(entry.checkedOffBy, 'Alice');
    assert.equal(entry.userStoreId, 'alice-costco');

    const cleared = await call(client, 'clear_checked_items', { store: 'Costco' });
    assert.deepEqual(cleared.data.removed, ['Milk']);
    assert.equal((await db.collection('reminders').where('userStoreId', '==', 'alice-costco').get()).size, 0);
    await client.close();
  });

  test('add_store reuses an existing store and enforces the free limit', async () => {
    const client = await connect(aliceToken);
    const again = await call(client, 'add_store', { name: 'COSTCO' });
    assert.equal(again.data.created, false);
    assert.equal(again.data.store.storeId, 'alice-costco');

    // Alice has 3 user_stores; the free plan allows 5.
    assert.equal((await call(client, 'add_store', { name: 'Whole Foods' })).data.created, true);
    assert.equal((await call(client, 'add_store', { name: "Trader Joe's" })).data.created, true);
    const over = await call(client, 'add_store', { name: 'Safeway' });
    assert.equal(over.isError, true);
    assert.match(over.text, /free Allim plan/);

    const tj = (await db.collection('user_stores').where('storeName', '==', "Trader Joe's").get()).docs[0].data();
    assert.equal(tj.storeId, 'trader-joes');
    assert.equal(tj.userEmail, 'alice@example.com');
    assert.equal(tj.permission, 'owner');
    assert.equal(tj.sortOrder, 4);

    await db.doc('users/alice').update({ isSubscribed: true });
    const premium = await connect(aliceToken);
    assert.equal((await call(premium, 'add_store', { name: 'Safeway' })).data.created, true);
    await client.close();
    await premium.close();
  });

  test('recipes can be saved and added to a store', async () => {
    const client = await connect(aliceToken);
    const saved = await call(client, 'create_recipe', { name: 'Pesto', ingredients: ['Basil', 'Pine nuts', 'Eggs'] });
    assert.equal(saved.data.recipe.name, 'Pesto');
    const doc = (await db.doc(`recipes/${saved.data.recipe.recipeId}`).get()).data();
    assert.equal(doc.userEmail, 'alice@example.com');
    assert.equal(typeof doc.createdAt, 'number');

    const listed = await call(client, 'list_recipes');
    assert.deepEqual(listed.data.recipes.map(r => r.name), ['Pesto']);

    const added = await call(client, 'add_recipe_to_store', { recipe: 'pesto', store: 'Costco' });
    assert.deepEqual(added.data.added.map(i => i.title), ['Basil', 'Pine nuts']);
    assert.deepEqual(added.data.alreadyOnList, ['Eggs']);
    await client.close();
  });

  test('ambiguous or unknown store names explain the choices', async () => {
    const client = await connect(aliceToken);
    const unknown = await call(client, 'get_items', { store: 'Walmart' });
    assert.equal(unknown.isError, true);
    assert.match(unknown.text, /"Costco" \(alice-costco\)/);
    const ambiguous = await call(client, 'get_items', { store: 't' });
    assert.equal(ambiguous.isError, true);
    assert.match(ambiguous.text, /More than one store/);
    await client.close();
  });
});

// ─── OAuth ────────────────────────────────────────────────────────────────────

const BASE = `http://127.0.0.1:${PORT}`;
const CALLBACK = 'http://localhost:7777/callback';

function sha256(text, encoding = 'hex') {
  return createHash('sha256').update(text).digest(encoding);
}

function pkce() {
  const verifier = randomBytes(32).toString('base64url');
  return { verifier, challenge: sha256(verifier, 'base64url') };
}

async function register(body) {
  const res = await fetch(`${BASE}/oauth/register`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ client_name: 'Test client', redirect_uris: [CALLBACK], ...body }),
  });
  return { status: res.status, body: await res.json() };
}

function requestIdFrom(html) {
  const json = /<script type="application\/json" id="allim-config">(.*?)<\/script>/s.exec(html)[1];
  return JSON.parse(json).requestId;
}

async function form(path, fields, headers = {}) {
  const res = await fetch(`${BASE}${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded', ...headers },
    body: new URLSearchParams(fields).toString(),
  });
  return { status: res.status, body: await res.json() };
}

async function decide(requestId, idToken, approve = true) {
  const res = await fetch(`${BASE}/oauth/authorize`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ request_id: requestId, id_token: idToken, approve }),
  });
  return { status: res.status, body: await res.json() };
}

function authorizeUrl(clientId, challenge, extra = {}) {
  const url = new URL(`${BASE}/oauth/authorize`);
  const params = {
    response_type: 'code', client_id: clientId, redirect_uri: CALLBACK,
    code_challenge: challenge, code_challenge_method: 'S256', state: 'xyz', ...extra,
  };
  for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);
  return url;
}

// Does the browser's part by hand: open the page, sign in, approve.
async function authorize(clientId, { idToken = 'test:alice@example.com', extra = {} } = {}) {
  const { verifier, challenge } = pkce();
  const page = await fetch(authorizeUrl(clientId, challenge, extra), { redirect: 'manual' });
  if (page.status !== 200) return { page };
  const decision = await decide(requestIdFrom(await page.text()), idToken);
  const redirect = decision.body.redirect ? new URL(decision.body.redirect) : null;
  return { page, decision, verifier, code: redirect?.searchParams.get('code'), redirect };
}

async function tokensFor(clientId) {
  const { code, verifier } = await authorize(clientId);
  const res = await form('/oauth/token', {
    grant_type: 'authorization_code', code, code_verifier: verifier, client_id: clientId, redirect_uri: CALLBACK,
  });
  assert.equal(res.status, 200, JSON.stringify(res.body));
  return res.body;
}

async function mcpStatus(accessToken) {
  const res = await fetch(`${BASE}/mcp`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json, text/event-stream',
      Authorization: `Bearer ${accessToken}`,
    },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' }),
  });
  return res.status;
}

describe('oauth', () => {
  test('discovery documents point at this server', async () => {
    const prm = await (await fetch(`${BASE}/.well-known/oauth-protected-resource/mcp`)).json();
    assert.equal(prm.resource, `${BASE}/mcp`);
    assert.deepEqual(prm.authorization_servers, [BASE]);
    const as = await (await fetch(`${BASE}/.well-known/oauth-authorization-server`)).json();
    assert.equal(as.issuer, BASE);
    assert.equal(as.token_endpoint, `${BASE}/oauth/token`);
    assert.equal(as.registration_endpoint, `${BASE}/oauth/register`);
    assert.deepEqual(as.code_challenge_methods_supported, ['S256']);
  });

  test('the MCP SDK client connects end to end with OAuth', async () => {
    const store = {};
    const provider = {
      get redirectUrl() { return CALLBACK; },
      get clientMetadata() {
        return {
          client_name: 'SDK test', redirect_uris: [CALLBACK], grant_types: ['authorization_code', 'refresh_token'],
          response_types: ['code'], token_endpoint_auth_method: 'none',
        };
      },
      state: () => 'sdk-state',
      clientInformation: () => store.client,
      saveClientInformation: info => { store.client = info; },
      tokens: () => store.tokens,
      saveTokens: tokens => { store.tokens = tokens; },
      redirectToAuthorization: url => { store.authUrl = url; },
      saveCodeVerifier: v => { store.verifier = v; },
      codeVerifier: () => store.verifier,
    };

    const transport = new StreamableHTTPClientTransport(URL_, { authProvider: provider });
    await assert.rejects(new Client({ name: 'sdk', version: '1' }).connect(transport), UnauthorizedError);
    assert.ok(store.client?.client_id, 'the SDK registered itself');
    assert.equal(store.authUrl.searchParams.get('resource'), `${BASE}/mcp`);

    const page = await fetch(store.authUrl);
    assert.equal(page.status, 200);
    const decision = await decide(requestIdFrom(await page.text()), 'test:alice@example.com');
    const back = new URL(decision.body.redirect);
    assert.equal(back.searchParams.get('state'), 'sdk-state');
    await transport.finishAuth(back.searchParams.get('code'));
    assert.ok(store.tokens.access_token.startsWith('allim_at_'));

    const client = new Client({ name: 'sdk', version: '1' });
    await client.connect(new StreamableHTTPClientTransport(URL_, { authProvider: provider }));
    const { data } = await call(client, 'list_stores');
    assert.deepEqual(data.stores.map(s => s.name), ['Costco', 'Target', 'Market']);
    await client.close();
  });

  test('registration only accepts known AI apps and loopback redirects', async () => {
    assert.equal((await register({ redirect_uris: ['https://claude.ai/api/mcp/auth_callback'] })).status, 201);
    assert.equal((await register({ redirect_uris: ['https://agent.meta.ai/api/hatch/oauth/callback'] })).status, 201);
    assert.equal((await register({ redirect_uris: ['https://agent.meta.ai/api/hatch/oauth/evil'] })).status, 400);
    // ChatGPT: the stable callback and the per-connection form.
    assert.equal((await register({ redirect_uris: ['https://chatgpt.com/connector_platform_oauth_redirect'] })).status, 201);
    assert.equal((await register({ redirect_uris: ['https://chatgpt.com/connector/oauth/abc_123-XYZ'] })).status, 201);
    for (const bad of [
      'https://chatgpt.com/connector/oauth/abc/../../evil',
      'https://chatgpt.com/connector/oauth/abc?next=https://evil.example',
      'https://chatgpt.com.evil.example/connector/oauth/abc',
      'https://chatgpt.com/connector/oauth/',
    ]) {
      assert.equal((await register({ redirect_uris: [bad] })).status, 400, bad);
    }
    // Grok: exact, trailing slash included.
    assert.equal((await register({ redirect_uris: ['https://grok.com/connectors-oauth-exchange-code/'] })).status, 201);
    assert.equal((await register({ redirect_uris: ['https://grok.com/connectors-oauth-exchange-code'] })).status, 400);
    assert.equal((await register({ redirect_uris: ['http://127.0.0.1:5555/cb'] })).status, 201);
    const evil = await register({ redirect_uris: ['https://evil.example/callback'] });
    assert.equal(evil.status, 400);
    assert.equal(evil.body.error, 'invalid_redirect_uri');
    assert.equal((await register({ redirect_uris: [] })).status, 400);
  });

  test('the authorize page refuses unknown clients and mismatched redirects without redirecting', async () => {
    const unknown = await fetch(authorizeUrl('nope', pkce().challenge), { redirect: 'manual' });
    assert.equal(unknown.status, 400);
    const { body } = await register({});
    const mismatch = await fetch(authorizeUrl(body.client_id, pkce().challenge, { redirect_uri: 'https://evil.example/cb' }), {
      redirect: 'manual',
    });
    assert.equal(mismatch.status, 400);
    assert.equal(mismatch.headers.get('location'), null);
  });

  test('PKCE is required', async () => {
    const { body } = await register({});
    const { page } = await authorize(body.client_id, { extra: { code_challenge: '' } });
    assert.equal(page.status, 302);
    const location = new URL(page.headers.get('location'));
    assert.equal(location.searchParams.get('error'), 'invalid_request');
    assert.equal(location.searchParams.get('state'), 'xyz');
  });

  test('the client name is escaped on the page, which cannot be framed', async () => {
    const { body } = await register({ client_name: '<img src=x onerror=alert(1)>' });
    const res = await fetch(authorizeUrl(body.client_id, pkce().challenge));
    const html = await res.text();
    assert.ok(!html.includes('<img src=x'));
    assert.ok(html.includes('&lt;img src=x'));
    assert.equal(res.headers.get('x-frame-options'), 'DENY');
  });

  test('sign-in is refused for unverified, unknown and forged accounts', async () => {
    const { body } = await register({});
    const unverified = await authorize(body.client_id, { idToken: 'test:alice@example.com:unverified' });
    assert.equal(unverified.decision.status, 403);
    assert.match(unverified.decision.body.error_description, /verify your email/);
    const stranger = await authorize(body.client_id, { idToken: 'test:nobody@example.com' });
    assert.equal(stranger.decision.status, 403);
    assert.match(stranger.decision.body.error_description, /No Allim account/);
    const forged = await authorize(body.client_id, { idToken: 'forged' });
    assert.equal(forged.decision.status, 401);
  });

  test('declining sends the user back with access_denied', async () => {
    const { body } = await register({});
    const page = await fetch(authorizeUrl(body.client_id, pkce().challenge, { state: 's1' }));
    const decision = await decide(requestIdFrom(await page.text()), undefined, false);
    const back = new URL(decision.body.redirect);
    assert.equal(back.searchParams.get('error'), 'access_denied');
    assert.equal(back.searchParams.get('state'), 's1');
  });

  test('a code works once, only with its PKCE verifier and its client', async () => {
    const { body } = await register({});
    const other = (await register({})).body;
    const exchange = (flow, fields) =>
      form('/oauth/token', { grant_type: 'authorization_code', code: flow.code, redirect_uri: CALLBACK, ...fields });

    const flow = await authorize(body.client_id);
    assert.equal((await exchange(flow, { client_id: body.client_id, code_verifier: 'wrong'.repeat(10) })).body.error, 'invalid_grant');
    // A failed attempt still burns the code.
    assert.equal((await exchange(flow, { client_id: body.client_id, code_verifier: flow.verifier })).body.error, 'invalid_grant');

    const flow2 = await authorize(body.client_id);
    assert.equal((await exchange(flow2, { client_id: other.client_id, code_verifier: flow2.verifier })).body.error, 'invalid_grant');

    const flow3 = await authorize(body.client_id);
    const ok = await exchange(flow3, { client_id: body.client_id, code_verifier: flow3.verifier });
    assert.equal(ok.status, 200);
    assert.equal(await mcpStatus(ok.body.access_token), 200);
    assert.equal((await exchange(flow3, { client_id: body.client_id, code_verifier: flow3.verifier })).body.error, 'invalid_grant');
  });

  test('refresh tokens rotate, and replaying an old one ends the connection', async () => {
    const { body } = await register({});
    const refresh = token => form('/oauth/token', { grant_type: 'refresh_token', refresh_token: token, client_id: body.client_id });
    const first = await tokensFor(body.client_id);
    const second = await refresh(first.refresh_token);
    assert.equal(second.status, 200);
    assert.notEqual(second.body.refresh_token, first.refresh_token);
    assert.equal(await mcpStatus(second.body.access_token), 200);

    // Replayed right away (a client retrying after a lost response): refused,
    // but the connection survives.
    assert.equal((await refresh(first.refresh_token)).body.error, 'invalid_grant');
    assert.equal(await mcpStatus(second.body.access_token), 200);

    // Replayed long after: someone else has a copy, so the whole grant ends.
    await db.doc(`mcp_oauth_tokens/${sha256(first.refresh_token)}`).update({ usedAt: Date.now() / 1000 - 600 });
    await refresh(first.refresh_token);
    assert.equal(await mcpStatus(second.body.access_token), 401);
    assert.equal((await refresh(second.body.refresh_token)).body.error, 'invalid_grant');
  });

  test('expired and revoked access tokens stop working', async () => {
    const { body } = await register({});
    const tokens = await tokensFor(body.client_id);
    await db.doc(`mcp_oauth_tokens/${sha256(tokens.access_token)}`).update({ expiresAt: Date.now() / 1000 - 1 });
    assert.equal(await mcpStatus(tokens.access_token), 401);

    const fresh = await tokensFor(body.client_id);
    assert.equal(await mcpStatus(fresh.access_token), 200);
    assert.equal((await form('/oauth/revoke', { token: fresh.refresh_token, client_id: body.client_id })).status, 200);
    assert.equal(await mcpStatus(fresh.access_token), 401);
  });

  test('a deleted account loses access', async () => {
    const { body } = await register({});
    const tokens = await tokensFor(body.client_id);
    await db.doc('users/alice').delete();
    assert.equal(await mcpStatus(tokens.access_token), 401);
    const refreshed = await form('/oauth/token', {
      grant_type: 'refresh_token', refresh_token: tokens.refresh_token, client_id: body.client_id,
    });
    assert.equal(refreshed.body.error, 'invalid_grant');
  });

  test('confidential clients must present their secret', async () => {
    const { body } = await register({ token_endpoint_auth_method: 'client_secret_post' });
    assert.ok(body.client_secret);
    const flow = await authorize(body.client_id);
    const noSecret = await form('/oauth/token', {
      grant_type: 'authorization_code', code: flow.code, code_verifier: flow.verifier, client_id: body.client_id,
    });
    assert.equal(noSecret.status, 401);
    assert.equal(noSecret.body.error, 'invalid_client');

    const flow2 = await authorize(body.client_id);
    const basic = Buffer.from(`${body.client_id}:${body.client_secret}`).toString('base64');
    const ok = await form(
      '/oauth/token',
      { grant_type: 'authorization_code', code: flow2.code, code_verifier: flow2.verifier },
      { Authorization: `Basic ${basic}` },
    );
    assert.equal(ok.status, 200);
  });
});
