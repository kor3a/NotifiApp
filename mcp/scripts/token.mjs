#!/usr/bin/env node
// ---------------------------------------------------------------------------
// Issue, list and revoke personal access tokens for the Allim MCP server.
//
//   npm run token -- create you@example.com --label "Claude"
//   npm run token -- list you@example.com
//   npm run token -- revoke <id>
//
// Runs with your Google application default credentials
// (`gcloud auth application-default login`) against the project in
// GCLOUD_PROJECT, or georeminder-pilot. Set FIRESTORE_EMULATOR_HOST to use the
// emulator instead. The token is printed once and only its hash is stored.
// ---------------------------------------------------------------------------
import { initializeApp } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import auth from '../lib/auth.js';

const { hashToken, newToken, TOKENS_COLLECTION } = auth;

function usage() {
  console.error('Usage: token.mjs create <email> [--label <text>] | list <email> | revoke <id>');
  process.exit(1);
}

const [command, arg, ...rest] = process.argv.slice(2);
if (!command || !arg) usage();

initializeApp({ projectId: process.env.GCLOUD_PROJECT ?? 'georeminder-pilot' });
const db = getFirestore();
const tokens = db.collection(TOKENS_COLLECTION);

async function userByEmail(email) {
  const snap = await db.collection('users').where('email', '==', email.trim()).limit(2).get();
  if (snap.empty) throw new Error(`No Allim user with email ${email}`);
  if (snap.size > 1) throw new Error(`More than one Allim user has email ${email}; issue the token by hand.`);
  return snap.docs[0];
}

if (command === 'create') {
  const user = await userByEmail(arg);
  const labelIndex = rest.indexOf('--label');
  const label = labelIndex >= 0 ? rest[labelIndex + 1] ?? '' : '';
  const token = newToken();
  const hash = hashToken(token);
  await tokens.doc(hash).set({
    userId: user.id,
    email: user.data().email,
    label,
    createdAt: Date.now() / 1000,
    revoked: false,
  });
  console.log(`Token for ${user.data().email} (user ${user.id}), id ${hash.slice(0, 12)}:`);
  console.log('');
  console.log(`  ${token}`);
  console.log('');
  console.log('It is shown only this once. Send it as:  Authorization: Bearer <token>');
} else if (command === 'list') {
  const snap = await tokens.where('email', '==', arg.trim()).get();
  if (snap.empty) console.log('No tokens.');
  for (const doc of snap.docs) {
    const t = doc.data();
    const used = t.lastUsedAt ? new Date(t.lastUsedAt * 1000).toISOString() : 'never';
    console.log(`${doc.id.slice(0, 12)}  ${t.revoked ? 'REVOKED' : 'active '}  label="${t.label ?? ''}"  last used ${used}`);
  }
} else if (command === 'revoke') {
  const snap = await tokens.get();
  const matches = snap.docs.filter(d => d.id.startsWith(arg));
  if (matches.length !== 1) throw new Error(`${matches.length} tokens match id ${arg}`);
  await matches[0].ref.update({ revoked: true, revokedAt: Date.now() / 1000 });
  console.log(`Revoked ${matches[0].id.slice(0, 12)} (${matches[0].data().email}).`);
} else {
  usage();
}
