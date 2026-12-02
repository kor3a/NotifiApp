# Allim MCP server

A remote [MCP](https://modelcontextprotocol.io) server that lets Claude (and other AI assistants) read and edit a user's Allim stores, items and recipes. Whatever the assistant changes shows up in the iOS and Android apps right away, including for people a store is shared with.

It runs as the `mcp` Cloud Function, in its own Firebase codebase (see `../firebase.json`). It's separate from `functions/`, so it deploys and scales on its own.

## Tools

| Tool | What it does | Hint |
|---|---|---|
| `list_stores` | The user's stores, how many items each still has, sharing, and permission | read-only |
| `get_items` | Items on one store's list, in app order | read-only |
| `add_items` | Adds items. A duplicate is skipped, and an item that was checked off goes back on the list | |
| `check_off_items` | Checks items off, or unchecks them | |
| `update_item` | Rename an item, or change its quantity, category or out-of-stock flag | |
| `remove_items` | Deletes items. Checked items are kept in purchase history | destructive |
| `clear_checked_items` | Removes every checked item from a store | destructive |
| `add_store` | Adds a store. The free plan allows 5 | |
| `list_recipes` / `create_recipe` | Saved recipes | read-only / – |
| `add_recipe_to_store` | Puts a recipe's ingredients on a store's list | |

Tools accept a store's ID or its name ("costco"). The server also sends Claude usage instructions, such as which categories to use when Smart Category is on.

## Security

The server writes through the Admin SDK, which **skips `firestore.rules`**. So `src/data.ts` makes the same checks the rules would:
- A user only ever sees stores from their own `user_stores`.
- Every item ID must live under one of those stores. An item in anyone else's store looks exactly like a missing one.
- A store shared view-only is read-only.

Writes use the same shapes as the apps: epoch-second timestamps, both `order` and `sortOrder`, edits fanned out to linked shared copies, `lastEditedBy` stamps, and `reminder_history` entries.

## Sign-in (OAuth)

Each person connects their own Allim account. The server is its own OAuth 2.1 authorization server ([src/oauth.ts](src/oauth.ts)), following the MCP authorization spec:

1. A request with no token gets a 401 pointing at `/.well-known/oauth-protected-resource/mcp`, which names this server as the authorization server. `/.well-known/oauth-authorization-server` lists the endpoints.
2. The AI app registers itself at `/oauth/register` (Dynamic Client Registration). Only the redirect URIs in [src/config.ts](src/config.ts) are accepted: Claude, ChatGPT (its stable callback and its per-connection `connector/oauth/{id}` form), Grok and Muse (Meta AI), plus loopback addresses for apps on the user's own computer. To support another AI app, add its exact callback URL there and redeploy.
3. The user's browser opens `/oauth/authorize`, a sign-in page ([src/page.ts](src/page.ts)) using Firebase Auth: email and password or Google, with Apple once it's enabled. The page shows which app is asking and what it can do. On **Allow**, it posts the Firebase ID token back. The server verifies it, finds the `users` document with that email, and redirects back with a one-time code. Unverified email/password accounts are refused, as in the apps.
4. The app trades the code plus its PKCE verifier at `/oauth/token` for a 1-hour access token (`allim_at_…`) and a 90-day refresh token (`allim_rt_…`). Refresh tokens rotate on every use. Replaying an old one more than 2 minutes later ends the whole connection. `/oauth/revoke` also ends it.

Every secret (sign-in request IDs, codes, tokens, client secrets) is stored only as a SHA-256 hash, in `mcp_oauth_*` collections that the rules deny to clients. A connection stops working as soon as its account is deleted, or its username belongs to a different email.

**Personal access tokens** (`allim_pat_…`, from `npm run token`) still work for testing. They're stored in `mcp_tokens/{hash}`.

### Settings in Firebase

- **Authorized domains:** Firebase Console → Authentication → Settings → Authorized domains must include the server's host (`mcp-tcn5kjzjdq-uc.a.run.app`), or Google sign-in on the page fails. Email and password sign-in works without it.
- **Apple:** add the Apple Services ID and key in Firebase Auth (see `SOCIAL_LOGIN_SETUP.md`), then deploy with `ALLIM_MCP_APPLE_SIGN_IN=true`.
- **Cleanup:** OAuth documents carry an `expireAt` timestamp. To delete expired ones automatically, add a Firestore TTL policy on `expireAt` for `mcp_oauth_requests`, `mcp_oauth_codes` and `mcp_oauth_tokens`.
- **Public URL:** discovery has to be served at the domain root, which `cloudfunctions.net/mcp` can't do. So the public address is the Cloud Run URL, `https://mcp-tcn5kjzjdq-uc.a.run.app/mcp`. Set `ALLIM_MCP_PUBLIC_URL` when a custom domain replaces it.

## Develop and test

```powershell
cd mcp; npm install
```

```powershell
npm test
```

`npm test` runs the end-to-end tests: a real MCP client calls the server, which reads and writes the Firestore emulator. firebase-tools 15 needs Java 21+. On Java 17, run the tests with firebase-tools 13 instead:

```powershell
npm run build; npx firebase-tools@13.35.1 emulators:exec --config test/firebase.json --only firestore --project demo-allim-mcp "node --test test/mcp.test.mjs"
```

## Deploy and connect

```powershell
firebase deploy --only functions:mcp
```

**With OAuth (how everyone connects):** in Claude, go to **Customize → Connectors → + Add → Add custom connector**. Enter `https://mcp-tcn5kjzjdq-uc.a.run.app/mcp` and leave the OAuth fields empty. Claude registers itself, opens the Allim sign-in page, and you choose **Allow**. Use the `run.app` URL, not the `cloudfunctions.net` one: Claude checks that the discovery documents describe the same address it connected to.

**With a personal token (testing):** this needs `gcloud auth application-default login` with an account that can access the project.

```powershell
cd mcp; npm run token -- create you@example.com --label "Claude"
```

Then use `https://…/mcp/k/allim_pat_…` as the connector URL, or send the token as `Authorization: Bearer allim_pat_…` where Claude offers request headers. A token in the URL appears in request logs, so revoke it when you're done:

```powershell
npm run token -- revoke <id>
```

Free Claude plans allow one custom connector.

## Roadmap to the public Claude directory

1. ~~OAuth~~ done.
2. **Custom domain** (for example `mcp.nearbuyallim.com`), so the URL doesn't name the Firebase project. Add it to Firebase Auth's authorized domains too.
3. **Apple sign-in** on the web (see Settings in Firebase above).
4. **Plugin bundle:** the connector plus skills such as "plan a week of meals into store lists".
5. **Submission** at claude.ai/directory/manage. You'll need a documentation URL, a privacy policy URL, a support contact, an icon, and a demo account for reviewers. The tool annotations are already in place.
6. Not yet supported: push notifications to shared-store members when the AI edits their list, removing or sharing stores, photos, and a "Connected apps" screen in the Allim app for disconnecting.
