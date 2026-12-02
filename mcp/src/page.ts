// ---------------------------------------------------------------------------
// The pages a person sees while connecting Allim to an AI assistant: sign in
// with their Allim account (Firebase Auth, the same accounts as the apps),
// then approve access. Colours and icon are the website's
// (website/src/index.css, website/public/allim-icon.svg).
// ---------------------------------------------------------------------------

const FIREBASE_SDK = 'https://www.gstatic.com/firebasejs/13.4.0';

export const PAGE_HEADERS = {
  'Content-Type': 'text/html; charset=utf-8',
  'Cache-Control': 'no-store',
  'X-Frame-Options': 'DENY',
  'Content-Security-Policy': "frame-ancestors 'none'; base-uri 'none'; object-src 'none'",
  'Referrer-Policy': 'no-referrer',
  'X-Content-Type-Options': 'nosniff',
};

function escapeHtml(text: string): string {
  return text.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
}

// JSON for a <script type="application/json"> block: no "</script>" breakouts.
function scriptJson(value: unknown): string {
  return JSON.stringify(value).replace(/</g, '\\u003c').replace(/>/g, '\\u003e').replace(/&/g, '\\u0026');
}

const ICON = `<svg class="icon" viewBox="0 0 1024 1024" aria-hidden="true"><rect width="1024" height="1024" rx="230" fill="#0B7285"/><g fill="none" stroke="#E0F1F4" stroke-width="26" stroke-linecap="round" stroke-linejoin="round"><path d="M184.5 389.5 L258.2 258.1 A84.9 84.9 0 0 1 332.1 215 L691.6 215 A84.9 84.9 0 0 1 765.7 258 L839.5 389.5"/><path d="M184.5 389.5 H839.5"/><path d="M184.5 389.5 V474.8 A65.5 65.5 0 0 0 315.5 474.8 V389.5"/><path d="M315.5 389.5 V474.8 A65.5 65.5 0 0 0 446.5 474.8 V389.5"/><path d="M446.5 389.5 V474.8 A65.5 65.5 0 0 0 577.5 474.8 V389.5"/><path d="M577.5 389.5 V474.8 A65.5 65.5 0 0 0 708.5 474.8 V389.5"/><path d="M708.5 389.5 V474.8 A65.5 65.5 0 0 0 839.5 474.8 V389.5"/><path d="M250.5 540.3 V752 A46 46 0 0 0 296.5 798 H728 A46 46 0 0 0 774 752 V540.3"/></g><circle cx="721.5" cy="751.5" r="96.5" fill="#D94F16"/><path d="M670 754 L706 791 L779 717" fill="none" stroke="#fff" stroke-width="28" stroke-linecap="round" stroke-linejoin="round"/></svg>`;

const STYLES = `
:root {
  --canvas: #f4f1ea; --card: #ffffff; --field: #eef0f2; --line: #dcd6c9;
  --teal: #0b7285; --teal-deep: #075661; --wash: #e0f1f4;
  --orange: #d94f16; --orange-wash: #fceae1;
  --ink: #16191c; --ink-2: #4a5157; --ink-3: #6f767c;
}
* { box-sizing: border-box; }
html, body { margin: 0; }
body {
  min-height: 100vh; display: flex; align-items: center; justify-content: center;
  padding: 40px 16px; background: var(--canvas); color: var(--ink);
  font: 15px/1.5 ui-sans-serif, system-ui, -apple-system, "Segoe UI", Roboto, sans-serif;
  -webkit-font-smoothing: antialiased;
}
main { width: 100%; max-width: 400px; }
.brand { display: flex; align-items: center; justify-content: center; gap: 10px; margin-bottom: 28px; }
.icon { width: 40px; height: 40px; }
.brand span { font-size: 26px; font-weight: 800; letter-spacing: -0.03em; }
.card {
  background: var(--card); border: 1px solid var(--line); border-radius: 24px; padding: 28px 24px;
  box-shadow: 0 18px 40px -24px rgba(22, 25, 28, 0.35);
}
h1 { font-size: 24px; line-height: 1.2; letter-spacing: -0.02em; margin: 0; font-weight: 800; }
.lede { margin: 6px 0 0; color: var(--ink-2); }
.lede strong { color: var(--ink); }
label { display: block; margin-top: 16px; font-size: 13px; font-weight: 600; color: var(--ink-2); }
input {
  display: block; width: 100%; margin-top: 6px; padding: 11px 14px; font: inherit; color: var(--ink);
  background: var(--field); border: 1.5px solid transparent; border-radius: 12px; outline: none;
}
input:focus { border-color: var(--teal); background: #fff; }
button {
  font: inherit; font-weight: 700; cursor: pointer; border-radius: 12px; padding: 12px 16px; width: 100%;
  border: 1.5px solid transparent; transition: background 0.15s, border-color 0.15s;
}
button:focus-visible { outline: 3px solid var(--wash); outline-offset: 2px; }
button:disabled { opacity: 0.6; cursor: default; }
.primary { background: var(--teal); color: #fff; }
.primary:hover:not(:disabled) { background: var(--teal-deep); }
.secondary { background: #fff; color: var(--ink); border-color: var(--line); }
.secondary:hover:not(:disabled) { border-color: var(--ink-3); }
.provider { display: flex; align-items: center; justify-content: center; gap: 10px; margin-top: 10px; }
.lede + .provider { margin-top: 22px; }
.provider svg { width: 18px; height: 18px; }
.link { background: none; border: 0; width: auto; padding: 0; color: var(--teal); font-weight: 600; font-size: 13px; }
.divider { display: flex; align-items: center; gap: 12px; margin: 20px 0 4px; color: var(--ink-3); font-size: 13px; }
.divider::before, .divider::after { content: ""; flex: 1; height: 1px; background: var(--line); }
.row { display: flex; justify-content: flex-end; margin-top: 8px; }
.note { margin-top: 16px; padding: 10px 12px; border-radius: 12px; font-size: 14px; }
.note.error { background: var(--orange-wash); color: #8a2f0a; }
.note.info { background: var(--wash); color: var(--teal-deep); }
.account { display: flex; align-items: center; justify-content: space-between; gap: 12px;
  margin-top: 18px; padding: 12px 14px; border-radius: 14px; background: var(--field); font-size: 14px; }
.account span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
ul.perms { list-style: none; padding: 0; margin: 18px 0 0; }
ul.perms li { display: flex; gap: 10px; align-items: flex-start; padding: 7px 0; color: var(--ink-2); }
ul.perms svg { flex: none; width: 20px; height: 20px; margin-top: 1px; }
.actions { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; margin-top: 22px; }
.fine { margin-top: 18px; text-align: center; font-size: 13px; color: var(--ink-3); }
[hidden] { display: none !important; }
`;

const CHECK = '<svg viewBox="0 0 20 20" aria-hidden="true"><circle cx="10" cy="10" r="10" fill="#e0f1f4"/><path d="M6 10.5l2.6 2.6L14.2 7.4" fill="none" stroke="#075661" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>';
const GOOGLE = '<svg viewBox="0 0 48 48" aria-hidden="true"><path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z"/><path fill="#FF3D00" d="M6.3 14.7l6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z"/><path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-7.9l-6.5 5C9.5 39.6 16.2 44 24 44z"/><path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z"/></svg>';
const APPLE = '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M16.4 12.6c0-2.6 2.1-3.8 2.2-3.9-1.2-1.8-3.1-2-3.7-2-1.6-.2-3.1.9-3.9.9-.8 0-2-.9-3.4-.9-1.7 0-3.3 1-4.2 2.6-1.8 3.1-.5 7.7 1.3 10.2.9 1.2 1.9 2.6 3.2 2.6 1.3-.1 1.8-.8 3.3-.8 1.6 0 2 .8 3.4.8 1.4 0 2.3-1.3 3.1-2.5 1-1.4 1.4-2.8 1.4-2.9 0 0-2.7-1-2.7-4.1zM13.9 5c.7-.9 1.2-2 1.1-3.2-1 0-2.3.7-3 1.6-.7.8-1.2 2-1.1 3.1 1.1.1 2.3-.6 3-1.5z"/></svg>';

function shell(title: string, body: string, script = ''): string {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<title>${escapeHtml(title)}</title>
<style>${STYLES}</style>
</head>
<body>
<main>
  <div class="brand">${ICON}<span>Allim</span></div>
  ${body}
</main>
${script}
</body>
</html>`;
}

export function renderErrorPage(title: string, message: string): string {
  return shell(
    `${title} · Allim`,
    `<div class="card"><h1>${escapeHtml(title)}</h1><p class="lede">${escapeHtml(message)}</p></div>`,
  );
}

export interface AuthorizePageInput {
  requestId: string;
  clientName: string;
  /** Where the app sends you back (e.g. "claude.ai"); null for an app on this computer. */
  clientHost: string | null;
  firebaseConfig: Record<string, string>;
  appleSignIn: boolean;
}

export function renderAuthorizePage(input: AuthorizePageInput): string {
  const client = escapeHtml(input.clientName);
  const origin = input.clientHost ? ` <span class="host">(${escapeHtml(input.clientHost)})</span>` : ' on this computer';
  const config = { requestId: input.requestId, firebase: input.firebaseConfig };

  const body = `
  <section class="card" id="signin" aria-labelledby="signin-title">
    <h1 id="signin-title">Sign in to Allim</h1>
    <p class="lede"><strong>${client}</strong>${origin} wants to connect to your Allim lists. Use the account you use in the app.</p>

    <button type="button" class="secondary provider" id="google">${GOOGLE}Continue with Google</button>
    ${input.appleSignIn ? `<button type="button" class="secondary provider" id="apple">${APPLE}Continue with Apple</button>` : ''}

    <div class="divider">or with email</div>
    <form id="email-form" novalidate>
      <label for="email">Email</label>
      <input id="email" type="email" autocomplete="username" placeholder="you@example.com" required>
      <label for="password">Password</label>
      <input id="password" type="password" autocomplete="current-password" required>
      <div class="row"><button type="button" class="link" id="forgot">Forgot password?</button></div>
      <button type="submit" class="primary" id="email-submit" style="margin-top:14px">Sign in</button>
    </form>
    <div class="note error" id="signin-error" role="alert" hidden></div>
    <div class="note info" id="signin-info" role="status" hidden></div>
  </section>

  <section class="card" id="consent" aria-labelledby="consent-title" hidden>
    <h1 id="consent-title">Allow ${client} to use Allim?</h1>
    <p class="lede"><strong>${client}</strong>${origin} will be able to:</p>
    <ul class="perms">
      <li>${CHECK}<span>See your stores, the items on them, and your recipes</span></li>
      <li>${CHECK}<span>Add, check off, edit and remove items</span></li>
      <li>${CHECK}<span>Add stores and save recipes</span></li>
    </ul>
    <div class="account"><span>Signed in as <strong id="who"></strong></span><button type="button" class="link" id="switch">Switch</button></div>
    <div class="note error" id="consent-error" role="alert" hidden></div>
    <div class="actions">
      <button type="button" class="secondary" id="deny">Cancel</button>
      <button type="button" class="primary" id="allow">Allow</button>
    </div>
    <p class="fine">Changes show up in the Allim app, including for people your stores are shared with. You can disconnect at any time from ${client}.</p>
  </section>

  <section class="card" id="done" hidden>
    <h1>You're connected</h1>
    <p class="lede">Taking you back to ${client}…</p>
  </section>`;

  const script = `<script type="application/json" id="allim-config">${scriptJson(config)}</script>
<script type="module">
import { initializeApp } from '${FIREBASE_SDK}/firebase-app.js';
import {
  getAuth, setPersistence, inMemoryPersistence, signInWithEmailAndPassword, signInWithPopup,
  sendPasswordResetEmail, GoogleAuthProvider, OAuthProvider, signOut,
} from '${FIREBASE_SDK}/firebase-auth.js';

const config = JSON.parse(document.getElementById('allim-config').textContent);
const auth = getAuth(initializeApp(config.firebase));
// Nothing is remembered in this browser: each connection signs in afresh.
const ready = setPersistence(auth, inMemoryPersistence);
const $ = id => document.getElementById(id);

function show(section) {
  for (const id of ['signin', 'consent', 'done']) $(id).hidden = id !== section;
}
function note(id, text) {
  $(id).textContent = text || '';
  $(id).hidden = !text;
}
function busy(on, ...ids) {
  for (const id of ids) if ($(id)) $(id).disabled = on;
}
// Firebase Auth error codes, worded like the apps (website/src/app/auth.ts).
function message(err) {
  switch (err && err.code) {
    case 'auth/invalid-credential': case 'auth/wrong-password': case 'auth/user-not-found':
      return 'The email or password you entered is incorrect.';
    case 'auth/invalid-email': return "That email address doesn't look right.";
    case 'auth/user-disabled': return 'This account has been disabled. Please contact support.';
    case 'auth/too-many-requests': return 'Too many unsuccessful attempts. Wait a few minutes and try again.';
    case 'auth/network-request-failed': return 'Network error. Check your connection and try again.';
    case 'auth/popup-blocked': return 'Your browser blocked the sign-in window. Allow pop-ups for this page and try again.';
    case 'auth/unauthorized-domain': return 'This sign-in option is not available here yet. Please sign in with your email and password.';
    case 'auth/account-exists-with-different-credential':
      return 'You signed up for Allim another way. Use the sign-in method you use in the app.';
    default: return 'Something went wrong. Please try again.';
  }
}

async function signedIn(user) {
  if (user.providerData.every(p => p.providerId === 'password') && !user.emailVerified) {
    await signOut(auth);
    note('signin-error', 'Please verify your email before signing in. Check your inbox for the verification link.');
    return;
  }
  $('who').textContent = user.email || 'your account';
  note('consent-error', '');
  show('consent');
  $('allow').focus();
}

async function withProvider(provider) {
  note('signin-error', '');
  busy(true, 'google', 'apple', 'email-submit');
  try {
    await ready;
    const { user } = await signInWithPopup(auth, provider);
    await signedIn(user);
  } catch (err) {
    if (err && (err.code === 'auth/popup-closed-by-user' || err.code === 'auth/cancelled-popup-request')) return;
    note('signin-error', message(err));
  } finally {
    busy(false, 'google', 'apple', 'email-submit');
  }
}

$('google').addEventListener('click', () => {
  const provider = new GoogleAuthProvider();
  provider.setCustomParameters({ prompt: 'select_account' });
  withProvider(provider);
});
if ($('apple')) $('apple').addEventListener('click', () => {
  const provider = new OAuthProvider('apple.com');
  provider.addScope('email');
  withProvider(provider);
});

$('email-form').addEventListener('submit', async event => {
  event.preventDefault();
  note('signin-error', '');
  note('signin-info', '');
  const email = $('email').value.trim();
  const password = $('password').value;
  if (!email || !password) return note('signin-error', 'Enter both your email and password.');
  busy(true, 'google', 'apple', 'email-submit');
  $('email-submit').textContent = 'Signing in…';
  try {
    await ready;
    const { user } = await signInWithEmailAndPassword(auth, email, password);
    await signedIn(user);
  } catch (err) {
    note('signin-error', message(err));
  } finally {
    busy(false, 'google', 'apple', 'email-submit');
    $('email-submit').textContent = 'Sign in';
  }
});

$('forgot').addEventListener('click', async () => {
  note('signin-error', '');
  const email = $('email').value.trim();
  if (!email) return note('signin-error', 'Enter your email above, then choose Forgot password.');
  try {
    await sendPasswordResetEmail(auth, email);
  } catch (err) {
    if (err && err.code === 'auth/invalid-email') return note('signin-error', message(err));
  }
  // The same answer whether or not the account exists.
  note('signin-info', 'If an Allim account uses that email, a password reset link is on its way.');
});

$('switch').addEventListener('click', async () => {
  await signOut(auth);
  $('password').value = '';
  show('signin');
});

async function decide(approve) {
  note('consent-error', '');
  busy(true, 'allow', 'deny', 'switch');
  try {
    const body = { request_id: config.requestId, approve };
    if (approve) body.id_token = await auth.currentUser.getIdToken(true);
    const response = await fetch(location.pathname, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    const result = await response.json().catch(() => ({}));
    if (!response.ok || !result.redirect) {
      note('consent-error', result.error_description || 'Something went wrong. Please try again.');
      busy(false, 'allow', 'deny', 'switch');
      return;
    }
    if (approve) show('done');
    await signOut(auth).catch(() => {});
    location.assign(result.redirect);
  } catch (err) {
    note('consent-error', 'Network error. Check your connection and try again.');
    busy(false, 'allow', 'deny', 'switch');
  }
}
$('allow').addEventListener('click', () => decide(true));
$('deny').addEventListener('click', () => decide(false));
</script>`;

  return shell(`Connect ${input.clientName} to Allim`, body, script);
}
