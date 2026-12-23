/**
 * Firebase Cloud Functions — NotifiApp background push notifications
 *
 * WHY THIS EXISTS
 * ---------------
 * The iOS app uses Firestore real-time listeners to detect incoming events
 * (messages, friend requests, on-my-way, reminder changes) and then fires local
 * notifications.  iOS suspends the app ~30 s after it moves to the background,
 * which kills those listeners.  When the user reopens the app all queued events
 * arrive at once, causing a burst of notifications.
 *
 * These Cloud Functions watch the same Firestore collections server-side.  When
 * a document is created they look up the recipient's FCM token and push an APNs
 * notification immediately — no running app required.
 *
 * SETUP CHECKLIST (one-time, done in consoles — not in code)
 * -----------------------------------------------------------
 * 1. Firebase Console → Project Settings → Cloud Messaging
 *    Upload your Apple APNs Auth Key (.p8) or APNs Certificate.
 * 2. Xcode → Signing & Capabilities → add "Push Notifications" capability.
 * 3. Xcode → Signing & Capabilities → add "Background Modes" and tick
 *    "Remote notifications".
 * 4. In the Swift Package Manager dependencies already linked in this project,
 *    add the "FirebaseMessaging" library to the app target.
 * 5. Deploy these functions:
 *      cd functions && npm install
 *      firebase deploy --only functions
 *
 * FIRESTORE TOKEN FIELD
 * ---------------------
 * Each user document in the `users` collection must have a `fcmToken` field.
 * FCMTokenManager.swift (added alongside this file) writes/refreshes the token
 * automatically when the app launches or the token rotates.
 */

const { onDocumentCreated, onDocumentWritten } = require('firebase-functions/v2/firestore');
const { onCall, HttpsError } = require('firebase-functions/v2/https');
const { defineSecret } = require('firebase-functions/params');
const { setGlobalOptions } = require('firebase-functions/v2');
// Gen 1 API, for cleanupDeletedUser. Since firebase-functions 6 the package root
// exports the v2 API, so v1 triggers must come from this path.
const functions = require('firebase-functions/v1');
const { initializeApp } = require('firebase-admin/app');
const { getFirestore, FieldValue } = require('firebase-admin/firestore');
const { getMessaging } = require('firebase-admin/messaging');
const { getStorage } = require('firebase-admin/storage');
const { getAuth } = require('firebase-admin/auth');
const categoryMemory = require('./categoryMemory');

initializeApp();

// Caps how far each Gen-2 function can scale, which also bounds what the paid
// proxies (OpenAI, Places, Logo.dev) can spend under a burst of calls. Stated in
// code so a redeploy can't leave a function uncapped. Gen-1 functions
// (cleanupDeletedUser) don't read this.
setGlobalOptions({ maxInstances: 20 });

// Resend API key — set once with:  firebase functions:secrets:set RESEND_API_KEY
const RESEND_API_KEY = defineSecret('RESEND_API_KEY');

// Google Places API key — set once with:
//   firebase functions:secrets:set GOOGLE_PLACES_API_KEY
// Enable "Places API (New)" + billing on the Google Cloud project first.
const GOOGLE_PLACES_API_KEY = defineSecret('GOOGLE_PLACES_API_KEY');

// OpenAI API key — set once with:  firebase functions:secrets:set OPENAI_API_KEY
// Used only by the `openAIChat` proxy so the key never ships inside the app
// binary (where it could be extracted and used to run up charges). After the
// app build that calls this proxy is live, ROTATE any key previously embedded
// in the client (Info.plist / Secrets.xcconfig) — treat it as compromised.
const OPENAI_API_KEY = defineSecret('OPENAI_API_KEY');

// Logo.dev SECRET key — set once with:
//   firebase functions:secrets:set LOGO_DEV_SECRET_KEY
// Used only by the `logoBrandSearch` proxy so the secret never ships inside the
// app binary (where it could be extracted and used to run up the Logo.dev
// quota/bill). The *publishable* LOGO_DEV_TOKEN stays in the app — it is safe to
// embed and is only used to build logo image URLs. After the app build that
// calls this proxy is live, ROTATE any secret previously embedded in the client
// (Info.plist / Secrets.xcconfig) — treat it as compromised.
const LOGO_DEV_SECRET_KEY = defineSecret('LOGO_DEV_SECRET_KEY');

// Sender address for verification emails. MUST be on a domain you've verified in
// Resend (https://resend.com/domains). For quick testing Resend also allows
// "onboarding@resend.dev", but that can only deliver to your own Resend account
// email. Set this in production via functions/.env (see .env.example) — Firebase
// loads that file into process.env at deploy time. A shell `export` before
// `firebase deploy` does NOT reach the deployed Gen-2 runtime.
const VERIFICATION_FROM_EMAIL =
    process.env.VERIFICATION_FROM_EMAIL || 'Allim <onboarding@resend.dev>';

// Sender + destination for in-app "Report & Feedback" submissions. The sender
// MUST be on a domain you've verified in Resend (the onboarding@resend.dev
// fallback only delivers to your own Resend account email — fine for testing).
// Set both in functions/.env (see .env.example). FEEDBACK_TO_EMAIL is the inbox
// that receives user reports.
const FEEDBACK_FROM_EMAIL =
    process.env.FEEDBACK_FROM_EMAIL || 'Allim Feedback <onboarding@resend.dev>';
const FEEDBACK_TO_EMAIL =
    process.env.FEEDBACK_TO_EMAIL || 'jjamesubongdev@gmail.com';

const db = getFirestore();

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/**
 * Look up a user's FCM token by their userId field in the `users` collection.
 * Returns `{ token, userDocRef, email }` so callers can pass the owning document
 * to sendFCM for stale-token cleanup, or null when no document/token is found.
 *
 * `fallbackEmail` covers recipients whose userId changed after a store was
 * shared with them: their user_store (and so the notification doc) still
 * carries the old userId, which matches no `users` document, while the email
 * both apps also write still finds them.
 */
async function getFCMToken(userId, fallbackEmail) {
    let snap = await db
        .collection('users')
        .where('userId', '==', userId)
        .limit(1)
        .get();
    if (snap.empty && fallbackEmail) {
        // users docs store emails lowercased (see SignupViewModel / MessagingService)
        snap = await db
            .collection('users')
            .where('email', '==', String(fallbackEmail).trim().toLowerCase())
            .limit(1)
            .get();
        if (!snap.empty) {
            console.log(`getFCMToken: no user document for userId="${userId}", found "${snap.docs[0].data().userId}" by recipient email`);
        }
    }
    if (snap.empty) {
        console.warn(`getFCMToken: no user document for userId="${userId}"`);
        return null;
    }
    const data = snap.docs[0].data();
    const token = data.fcmToken;
    if (!token) {
        console.warn(`getFCMToken: user "${userId}" has no fcmToken field in Firestore`);
        return null;
    }
    return { token, userDocRef: snap.docs[0].ref, email: data.email };
}

/** Case-insensitive email comparison; false when either side is missing. */
function sameEmail(a, b) {
    if (!a || !b) return false;
    return String(a).trim().toLowerCase() === String(b).trim().toLowerCase();
}

/**
 * Resolve a trustworthy display name for a notification sender.
 *
 * Firestore rules guarantee that when a notification doc carries a
 * `senderEmail` it equals the authenticated creator's email, so the name
 * looked up here cannot be spoofed. Falls back to the client-supplied
 * `fallbackName` when senderEmail is absent (docs written by legacy app
 * builds) or when no user document matches the email.
 */
async function resolveSenderName(senderEmail, fallbackName) {
    if (!senderEmail) return fallbackName;
    try {
        // users docs store emails lowercased (see SignupViewModel / MessagingService)
        const snap = await db
            .collection('users')
            .where('email', '==', senderEmail.trim().toLowerCase())
            .limit(1)
            .get();
        if (!snap.empty) {
            const name = snap.docs[0].data().name;
            if (name) return name;
        }
        console.warn(`resolveSenderName: no user/name for verified sender ${senderEmail}, using fallback`);
    } catch (err) {
        console.warn(`resolveSenderName: lookup failed for ${senderEmail}: ${err.message}`);
    }
    return fallbackName;
}

/**
 * Send an FCM notification to a single device token.
 *
 * @param {string} token  Recipient device's FCM registration token.
 * @param {string} title  Notification title.
 * @param {string} body   Notification body.
 * @param {Object} data    Optional string→string map forwarded to the app.
 * @param {Object} options Optional APNs tuning:
 *   - category {string}          APNs category. MUST match an identifier
 *       registered in NotificationManager.registerNotificationCategories.
 *       CarPlay visibility is decided app-side: only categories created with
 *       the `.allowInCarPlay` option surface on the CarPlay screen. Setting the
 *       category here also lets notification taps route correctly when the app
 *       is cold-launched from a push (the delegate falls back to `data.type`
 *       only when no categoryIdentifier is present).
 *   - interruptionLevel {string} APNs interruption level. Defaults to
 *       'time-sensitive' so reminders break through Focus modes — including the
 *       Driving Focus that CarPlay auto-enables. Requires the
 *       com.apple.developer.usernotifications.time-sensitive entitlement
 *       (already present on the app target).
 *   - threadId {string}          APNs thread id used to group related banners
 *       (e.g. all pushes for one store or conversation).
 *   - mutableContent {boolean}   When true, sets aps.mutable-content so the
 *       NotifiNotificationService extension can intercept and rewrite the
 *       notification (used to turn message pushes into communication
 *       notifications that are CarPlay-safe).
 *   - ownerDocRef {DocumentReference} The users doc this token was read from.
 *       When FCM reports the token as no longer registered (app uninstalled,
 *       or the token was invalidated on sign-out), the stale fcmToken field is
 *       deleted from that doc so future sends stop targeting a dead token.
 */
async function sendFCM(token, title, body, data = {}, options = {}) {
    const aps = {
        sound: 'default',
        // Increment the badge by 1 (FCM handles the actual count)
        badge: 1,
        // Default to time-sensitive so the notification is delivered even while
        // Driving Focus is active. Callers can override per notification type.
        'interruption-level': options.interruptionLevel || 'time-sensitive',
    };
    if (options.category) {
        aps.category = options.category;
    }
    if (options.threadId) {
        aps['thread-id'] = options.threadId;
    }
    if (options.mutableContent) {
        aps['mutable-content'] = 1;
    }

    const message = {
        token,
        notification: { title, body },
        // All values in the data map must be strings for FCM
        data: Object.fromEntries(
            Object.entries(data).map(([k, v]) => [k, String(v)])
        ),
        apns: {
            payload: { aps },
        },
    };

    try {
        const response = await getMessaging().send(message);
        console.log(`FCM sent OK — messageId: ${response}, token: …${token.slice(-8)}`);
    } catch (err) {
        console.error(`FCM send FAILED — token: …${token.slice(-8)}, code: ${err.code}, message: ${err.message}`);
        // Common error codes:
        //   messaging/registration-token-not-registered → stale token, app was uninstalled
        //     or the token was invalidated on sign-out
        //   messaging/invalid-argument → APNs key not uploaded to Firebase Console
        //   messaging/authentication-error → APNs credentials missing/expired in Firebase Console
        if (
            err.code === 'messaging/registration-token-not-registered' &&
            options.ownerDocRef
        ) {
            try {
                await options.ownerDocRef.update({ fcmToken: FieldValue.delete() });
                console.log(`sendFCM: cleared stale token from ${options.ownerDocRef.path}`);
            } catch (cleanupErr) {
                console.warn(`sendFCM: failed to clear stale token from ${options.ownerDocRef.path}: ${cleanupErr.message}`);
            }
        }
    }
}

// ---------------------------------------------------------------------------
// 0. FCM token deduplication
//
// WHY THIS EXISTS
// ---------------
// An FCM token identifies a DEVICE, not a user. Historically the app wrote the
// device token to whichever account was signed in and never cleaned up on
// sign-out, so every account that ever signed in on a phone kept that phone's
// token — and pushes addressed to a signed-out account were delivered to
// whoever was signed in on the device (wrong-recipient notifications).
//
// The app now invalidates the token on sign-out and re-writes it on sign-in,
// but existing user docs are still contaminated, and Firestore rules prevent
// the client from clearing tokens off OTHER users' documents. This trigger
// enforces one-owner-per-token with the Admin SDK: whenever a token is written
// to a user doc, the same token is deleted from every other user doc that
// still holds it. Existing contamination heals progressively as devices check
// in with their tokens.
//
// No retrigger loop: the cleanup writes only DELETE fcmToken, and deletions
// exit at the `!token` guard.
// ---------------------------------------------------------------------------
exports.dedupeFcmToken = onDocumentWritten('users/{docId}', async (event) => {
    const before = event.data?.before?.data();
    const after = event.data?.after?.data();
    const token = after?.fcmToken;

    // Only act when a token was newly set or changed on this doc.
    if (!token || token === before?.fcmToken) return;

    const snap = await db
        .collection('users')
        .where('fcmToken', '==', token)
        .get();
    const others = snap.docs.filter((doc) => doc.id !== event.params.docId);
    if (others.length === 0) return;

    const batch = db.batch();
    others.forEach((doc) => batch.update(doc.ref, { fcmToken: FieldValue.delete() }));
    await batch.commit();
    console.log(
        `dedupeFcmToken: token now owned by users/${event.params.docId}; ` +
        `cleared it from ${others.length} other doc(s): ${others.map((d) => d.id).join(', ')}`
    );
});

// ---------------------------------------------------------------------------
// 1. "On My Way" notifications
//    Document shape: { recipientUserId, recipientEmail, senderName, senderEmail?, storeName, travelTimeMinutes, createdAt }
// ---------------------------------------------------------------------------
exports.onMyWayNotification = onDocumentCreated(
    'on_my_way_notifications/{docId}',
    async (event) => {
        const data = event.data?.data();
        if (!data) return;

        const { recipientUserId, recipientEmail, senderName, senderEmail, storeName, travelTimeMinutes } = data;
        console.log(`onMyWayNotification fired — docId=${event.params.docId}, recipientUserId=${recipientUserId}`);
        if (!recipientUserId) { console.warn('onMyWayNotification: missing recipientUserId, skipping'); return; }

        const tokenEntry = await getFCMToken(recipientUserId, recipientEmail);
        if (!tokenEntry) { console.warn(`onMyWayNotification: no token for ${recipientUserId}, skipping`); return; }
        // A sender's own user_store under an old userId looks like another
        // member to their app; never push someone their own change.
        if (sameEmail(tokenEntry.email, senderEmail)) { console.log(`onMyWayNotification: recipient ${recipientUserId} is the sender, skipping`); return; }

        const displayName = await resolveSenderName(senderEmail, senderName || 'Someone');
        const mins = travelTimeMinutes || 0;
        const body =
            mins > 0
                ? `${displayName} is on their way to ${storeName} (~${mins} min)`
                : `${displayName} is heading to ${storeName}`;

        await sendFCM(tokenEntry.token, '🚗 On My Way', body, {
            type: 'on_my_way',
            storeName: storeName || '',
        }, {
            // ON_MY_WAY is registered with .allowInCarPlay — shows on CarPlay.
            category: 'ON_MY_WAY',
            threadId: `on-my-way-${storeName || ''}`,
            ownerDocRef: tokenEntry.userDocRef,
        });
    }
);

// ---------------------------------------------------------------------------
// 2. Shared reminder change notifications
//    Document shape: { recipientUserId, recipientEmail, senderName, senderEmail?, storeName, addedCount, otherChangeCount, createdAt }
// ---------------------------------------------------------------------------
exports.sharedReminderNotification = onDocumentCreated(
    'reminder_change_notifications/{docId}',
    async (event) => {
        const data = event.data?.data();
        if (!data) return;

        const { recipientUserId, recipientEmail, senderName, senderEmail, storeName, addedCount } = data;
        console.log(`sharedReminderNotification fired — docId=${event.params.docId}, recipientUserId=${recipientUserId}`);
        if (!recipientUserId) { console.warn('sharedReminderNotification: missing recipientUserId, skipping'); return; }

        const tokenEntry = await getFCMToken(recipientUserId, recipientEmail);
        if (!tokenEntry) { console.warn(`sharedReminderNotification: no token for ${recipientUserId}, skipping`); return; }
        // A sender's own user_store under an old userId looks like another
        // member to their app; never push someone their own change.
        if (sameEmail(tokenEntry.email, senderEmail)) { console.log(`sharedReminderNotification: recipient ${recipientUserId} is the sender, skipping`); return; }

        const displayName = await resolveSenderName(senderEmail, senderName || 'Someone');
        const added = addedCount || 0;
        const body =
            added > 0
                ? `${displayName} added ${added} reminder${added > 1 ? 's' : ''} to ${storeName}`
                : `${displayName} updated reminders for ${storeName}`;

        await sendFCM(tokenEntry.token, '📝 Reminder Updated', body, {
            type: 'reminder_change',
            storeName: storeName || '',
        }, {
            // SHARED_REMINDER_CHANGE is registered with .allowInCarPlay.
            category: 'SHARED_REMINDER_CHANGE',
            threadId: `shared-reminder-${storeName || ''}`,
            ownerDocRef: tokenEntry.userDocRef,
        });
    }
);

// ---------------------------------------------------------------------------
// 3. New message notifications
//    Document shape: { conversationId, senderId, senderName, content, createdAt, ... }
//    Recipient list is derived from the parent conversation's participantIds.
// ---------------------------------------------------------------------------
exports.newMessageNotification = onDocumentCreated(
    'messages/{docId}',
    async (event) => {
        const data = event.data?.data();
        if (!data) return;

        const { conversationId, senderId, senderName, content } = data;
        console.log(`newMessageNotification fired — docId=${event.params.docId}, conversationId=${conversationId}, senderId=${senderId}`);
        if (!conversationId || !senderId) return;

        // Fetch conversation to find all participants except the sender
        const convSnap = await db.collection('conversations').doc(conversationId).get();
        if (!convSnap.exists) return;

        const participantIds = convSnap.data()?.participantIds || [];
        const recipients = participantIds.filter((id) => id !== senderId);
        if (recipients.length === 0) return;

        const preview =
            content && content.length > 100 ? `${content.substring(0, 100)}…` : content || 'Sent you a message';

        // Use group name as notification title for group conversations
        const isGroup = convSnap.data()?.isGroup === true;
        const groupName = convSnap.data()?.groupName;
        const notificationTitle = isGroup && groupName
            ? groupName
            : (senderName || 'New Message');
        const notificationBody = isGroup
            ? `${senderName || 'Someone'}: ${preview}`
            : preview;

        await Promise.all(
            recipients.map(async (userId) => {
                const tokenEntry = await getFCMToken(userId);
                if (!tokenEntry) return;
                await sendFCM(tokenEntry.token, notificationTitle, notificationBody, {
                    type: 'message',
                    conversationId: conversationId,
                    isGroup: String(isGroup),
                    // Sender / group name forwarded so the NotifiNotificationService
                    // extension can build the INSendMessageIntent without parsing
                    // the (localized) title.
                    senderName: senderName || '',
                    groupName: groupName || '',
                }, {
                    // mutable-content lets the NotifiNotificationService extension
                    // rewrite this push into a communication notification, which
                    // renders sender-only on CarPlay (message body never shown).
                    // The NEW_MESSAGE category must be registered WITH
                    // .allowInCarPlay for CarPlay display — do that only once the
                    // extension target is in the build (see the runbook), so the
                    // raw body is never exposed on CarPlay in the meantime.
                    category: 'NEW_MESSAGE',
                    threadId: conversationId,
                    mutableContent: true,
                    ownerDocRef: tokenEntry.userDocRef,
                });
            })
        );
    }
);

// ---------------------------------------------------------------------------
// 5. User account cleanup
//    Triggered when a Firebase Auth user is deleted (from the app, Firebase
//    Console, or any other means).  The admin SDK bypasses Firestore security
//    rules, so this works even after the auth token is gone.
//
//    Deletes:
//      - users/{uid}  document
//      - reminders    where userId == uid
//      - user_stores  where userId == uid
//      - friends      where requesterId == uid  OR  receiverId == uid
//      - friend_requests where requesterId == uid  OR  receiverId == uid
//      - favorite_tags   where userId == uid
//      - profile_pictures/{uid}.jpg  from Cloud Storage
// ---------------------------------------------------------------------------
exports.cleanupDeletedUser = functions.auth.user().onDelete(async (user) => {
    const authUid = user.uid;
    const email = user.email;
    console.log(`cleanupDeletedUser: starting cleanup for authUid=${authUid}, email=${email}`);

    // Accounts without an email (e.g. anonymous ones) can't be matched to a
    // users document, and Firestore rejects a where() on undefined.
    if (!email) {
        console.warn(`cleanupDeletedUser: authUid=${authUid} has no email — nothing to match, skipping`);
        return;
    }

    // Firestore documents are keyed by username (the userId field), NOT the Firebase Auth UID.
    // The Auth UID is never stored in Firestore, so we must look up the user document by email.
    const userSnap = await db.collection('users').where('email', '==', email).limit(1).get();
    if (userSnap.empty) {
        console.warn(`cleanupDeletedUser: no Firestore user document found for email=${email} — nothing to clean up`);
        return;
    }

    const userDocRef = userSnap.docs[0].ref;
    const userId = userSnap.docs[0].data().userId; // username used as key in all collections
    console.log(`cleanupDeletedUser: found Firestore userId="${userId}", proceeding with deletion`);

    /**
     * Delete all documents returned by a Firestore Query using batched writes.
     * Batches are capped at 500 operations each (Firestore limit).
     */
    async function deleteQueryResults(query) {
        const snap = await query.get();
        if (snap.empty) return;

        const BATCH_SIZE = 500;
        for (let i = 0; i < snap.docs.length; i += BATCH_SIZE) {
            const batch = db.batch();
            snap.docs.slice(i, i + BATCH_SIZE).forEach((doc) => batch.delete(doc.ref));
            await batch.commit();
        }
    }

    const tasks = [
        // User document (document ID is the username, not the Auth UID)
        userDocRef.delete(),

        // Related documents that reference userId (the username)
        deleteQueryResults(db.collection('reminders').where('userId', '==', userId)),
        deleteQueryResults(db.collection('user_stores').where('userId', '==', userId)),
        deleteQueryResults(db.collection('friends').where('requesterId', '==', userId)),
        deleteQueryResults(db.collection('friends').where('receiverId', '==', userId)),
        deleteQueryResults(db.collection('friend_requests').where('requesterId', '==', userId)),
        deleteQueryResults(db.collection('friend_requests').where('receiverId', '==', userId)),
        deleteQueryResults(db.collection('favorite_tags').where('userId', '==', userId)),
    ];

    // Profile picture — ignore "not found" errors; the file may not exist
    const profilePicTask = getStorage()
        .bucket()
        .file(`profile_pictures/${userId}.jpg`)
        .delete()
        .catch((err) => {
            if (err.code !== 404) console.warn(`cleanupDeletedUser: storage delete error for userId=${userId}:`, err.message);
        });

    await Promise.all([...tasks, profilePicTask]);
    console.log(`cleanupDeletedUser: cleanup complete for userId="${userId}"`);
});

// ---------------------------------------------------------------------------
// 4. Friend request notifications
//    Document shape: { requesterId, requesterName, requesterEmail, receiverId, receiverName, receiverEmail, status, createdAt }
// ---------------------------------------------------------------------------
exports.friendRequestNotification = onDocumentCreated(
    'friends/{docId}',
    async (event) => {
        const data = event.data?.data();
        // Only notify on new *pending* requests
        if (!data || data.status !== 'pending') return;

        const { receiverId, requesterName } = data;
        console.log(`friendRequestNotification fired — docId=${event.params.docId}, receiverId=${receiverId}`);
        if (!receiverId) { console.warn('friendRequestNotification: missing receiverId, skipping'); return; }

        const tokenEntry = await getFCMToken(receiverId);
        if (!tokenEntry) { console.warn(`friendRequestNotification: no token for ${receiverId}, skipping`); return; }

        await sendFCM(
            tokenEntry.token,
            '👋 Friend Request',
            `${requesterName || 'Someone'} sent you a friend request`,
            { type: 'friend_request' },
            // FRIEND_REQUEST is registered with .allowInCarPlay.
            { category: 'FRIEND_REQUEST', ownerDocRef: tokenEntry.userDocRef }
        );
    }
);

// ---------------------------------------------------------------------------
// 6. Custom email verification
//
// WHY THIS EXISTS
// ---------------
// Firebase Auth's built-in verification email uses a locked template whose
// message body cannot be edited ("To help prevent spam, the message can't be
// edited on this email template"). The default body renders the link as a bare
// URL, which desktop mail clients auto-link but many MOBILE clients leave as
// plain, un-tappable text.
//
// To control the markup — and guarantee a real, tappable <a href> button on
// phones — we generate the verification link with the Admin SDK and send our
// own HTML email through Resend instead of calling user.sendEmailVerification()
// from the client.
//
// The link still points at Firebase's standard action handler, so the existing
// emailVerified flow (LoginScreen) keeps working unchanged.
//
// Callable from the app via:  functions().httpsCallable('sendVerificationEmail')()
// The caller must be signed in (true right after createUserWithEmailAndPassword).
// ---------------------------------------------------------------------------

/**
 * Build the verification email HTML. The link is wrapped in an explicit <a>
 * anchor styled as a button so every mail client — mobile included — renders it
 * as a tap target, with the raw URL repeated below as a copy/paste fallback.
 */
function buildVerificationEmailHtml(link) {
    return `<!DOCTYPE html>
<html>
  <body style="margin:0;padding:0;background:#f4f4f7;font-family:-apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif;">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f4f4f7;padding:24px 0;">
      <tr>
        <td align="center">
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:480px;background:#ffffff;border-radius:12px;padding:32px;">
            <tr>
              <td style="font-size:20px;font-weight:700;color:#111827;padding-bottom:12px;">
                Confirm your email
              </td>
            </tr>
            <tr>
              <td style="font-size:15px;line-height:22px;color:#374151;padding-bottom:24px;">
                Thanks for signing up for Allim. Tap the button below to verify your email address and finish setting up your account.
              </td>
            </tr>
            <tr>
              <td align="center" style="padding-bottom:24px;">
                <a href="${link}"
                   style="display:inline-block;background:#2563eb;color:#ffffff;font-size:16px;font-weight:600;text-decoration:none;padding:14px 28px;border-radius:8px;">
                  Verify my email
                </a>
              </td>
            </tr>
            <tr>
              <td style="font-size:13px;line-height:20px;color:#6b7280;padding-bottom:8px;">
                If the button doesn't work, copy and paste this link into your browser:
              </td>
            </tr>
            <tr>
              <td style="font-size:13px;line-height:20px;word-break:break-all;">
                <a href="${link}" style="color:#2563eb;">${link}</a>
              </td>
            </tr>
            <tr>
              <td style="font-size:12px;line-height:18px;color:#9ca3af;padding-top:24px;">
                If you didn't create an Allim account, you can safely ignore this email.
              </td>
            </tr>
          </table>
        </td>
      </tr>
    </table>
  </body>
</html>`;
}

/**
 * Generate a fresh verification link for `email` and deliver our custom HTML
 * email through Resend. Shared by `sendVerificationEmail` (authenticated resend)
 * and `checkEmailVerificationStatus` (unauthenticated resend during signup).
 *
 * Throws an HttpsError on failure so callers can surface a consistent error.
 */
async function deliverVerificationEmail(email) {
    // Generate the verification link using Firebase's standard action handler.
    let link;
    try {
        link = await getAuth().generateEmailVerificationLink(email);
    } catch (err) {
        console.error('deliverVerificationEmail: failed to generate link', err);
        throw new HttpsError('internal', 'Could not generate verification link.');
    }

    // Send our own custom HTML email via Resend.
    const { Resend } = require('resend');
    const resend = new Resend(RESEND_API_KEY.value());

    const { error } = await resend.emails.send({
        from: VERIFICATION_FROM_EMAIL,
        to: email,
        subject: 'Verify your email for Allim',
        html: buildVerificationEmailHtml(link),
        text:
            `Confirm your email for Allim by opening this link:\n\n${link}\n\n` +
            `If you didn't create an Allim account, you can ignore this email.`,
    });

    if (error) {
        console.error('deliverVerificationEmail: Resend send failed', error);
        throw new HttpsError('internal', 'Failed to send verification email.');
    }

    console.log(`deliverVerificationEmail: verification email sent to ${email}`);
}

exports.sendVerificationEmail = onCall(
    { secrets: [RESEND_API_KEY] },
    async (request) => {
        const auth = request.auth;
        if (!auth) {
            throw new HttpsError(
                'unauthenticated',
                'You must be signed in to request a verification email.'
            );
        }

        const email = auth.token.email;
        if (!email) {
            throw new HttpsError(
                'failed-precondition',
                'This account has no email address.'
            );
        }

        // Nothing to do if the address is already verified.
        if (auth.token.email_verified) {
            console.log(`sendVerificationEmail: ${email} already verified, skipping`);
            return { status: 'already_verified' };
        }

        await deliverVerificationEmail(email);
        return { status: 'sent' };
    }
);

// ---------------------------------------------------------------------------
// 7. Email verification status check (signup "email pending verification" UX)
//
// WHY THIS EXISTS
// ---------------
// When someone starts signing up but never confirms their email, their Firebase
// Auth account (and Firestore user doc) still exist. A later signup attempt with
// the same address fails with `auth/email-already-in-use`, which reads to the
// user as "this email is taken" — confusing when it's *their own* unconfirmed
// account.
//
// The client can't tell a verified account apart from an unverified one: Firebase
// Auth deliberately hides `emailVerified` from unauthenticated callers (and the
// signer-up doesn't necessarily know the original password). This callable uses
// the Admin SDK to look it up and, when the account is unverified, re-sends the
// verification link so the user can simply finish what they started.
//
// Callable from the app via:
//   functions().httpsCallable('checkEmailVerificationStatus')({ email })
//
// NOTE: This intentionally reveals whether an email is registered/verified, which
// is the product requirement here. The work it does (an Auth lookup plus, for
// unverified accounts, one email) is the same a normal signup attempt triggers,
// so it doesn't add meaningful enumeration or spam surface beyond signup itself.
// ---------------------------------------------------------------------------
exports.checkEmailVerificationStatus = onCall(
    { secrets: [RESEND_API_KEY] },
    async (request) => {
        const rawEmail = request.data?.email;
        if (!rawEmail || typeof rawEmail !== 'string') {
            throw new HttpsError(
                'invalid-argument',
                'An email address is required.'
            );
        }
        const email = rawEmail.trim().toLowerCase();

        let userRecord;
        try {
            userRecord = await getAuth().getUserByEmail(email);
        } catch (err) {
            if (err.code === 'auth/user-not-found') {
                // No account exists for this email — it's available to register.
                return { status: 'available' };
            }
            console.error('checkEmailVerificationStatus: lookup failed', err);
            throw new HttpsError('internal', 'Could not check this email address.');
        }

        if (userRecord.emailVerified) {
            return { status: 'verified' };
        }

        // Unverified account: re-send the verification link so they can finish
        // signing up. Surface a 'pending' status even if the resend itself fails,
        // so the app can still explain why signup was blocked.
        let resent = false;
        try {
            await deliverVerificationEmail(email);
            resent = true;
        } catch (err) {
            console.error('checkEmailVerificationStatus: resend failed', err);
        }
        return { status: 'pending', resent };
    }
);

// ---------------------------------------------------------------------------
// 8. In-app "Report & Feedback" submissions
//
// WHY THIS EXISTS
// ---------------
// The Report & Feedback screen used to hand off to the system Mail app via a
// mailto: link, which fails silently on devices with no mail account and forces
// the user to leave the app. Instead the app now calls this function directly:
// the user stays in the app, gets an immediate success/failure result, and the
// feedback is both archived in Firestore and emailed to the team via Resend.
//
// Callable from the app via:
//   functions().httpsCallable('submitFeedback')({ category, message, appVersion })
// The caller must be signed in.
// ---------------------------------------------------------------------------

const ALLOWED_FEEDBACK_CATEGORIES = [
    'General Feedback',
    'Report a Bug',
    'Feature Request',
];
const MAX_FEEDBACK_LENGTH = 5000;

/** Minimal HTML-escape so user text can't inject markup into the email body. */
function escapeHtml(str) {
    return String(str)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

/** Build the feedback notification email sent to the team inbox. */
function buildFeedbackEmailHtml({ category, message, reporterName, reporterEmail, reporterUserId, appVersion }) {
    const safeMessage = escapeHtml(message).replace(/\n/g, '<br>');
    const row = (label, value) => `
            <tr>
              <td style="font-size:13px;color:#6b7280;padding:4px 12px 4px 0;white-space:nowrap;vertical-align:top;">${label}</td>
              <td style="font-size:14px;color:#111827;padding:4px 0;">${escapeHtml(value || '—')}</td>
            </tr>`;
    return `<!DOCTYPE html>
<html>
  <body style="margin:0;padding:0;background:#f4f4f7;font-family:-apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif;">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f4f4f7;padding:24px 0;">
      <tr>
        <td align="center">
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:#ffffff;border-radius:12px;padding:32px;">
            <tr>
              <td style="font-size:20px;font-weight:700;color:#111827;padding-bottom:4px;">
                New ${escapeHtml(category)}
              </td>
            </tr>
            <tr>
              <td style="font-size:13px;color:#6b7280;padding-bottom:20px;">
                Submitted from the Allim app
              </td>
            </tr>
            <tr>
              <td style="padding-bottom:20px;">
                <table role="presentation" cellpadding="0" cellspacing="0">
                  ${row('Category', category)}
                  ${row('From', reporterName)}
                  ${row('Email', reporterEmail)}
                  ${row('Username', reporterUserId)}
                  ${row('App version', appVersion)}
                </table>
              </td>
            </tr>
            <tr>
              <td style="font-size:13px;font-weight:600;color:#6b7280;padding-bottom:8px;text-transform:uppercase;letter-spacing:0.5px;">
                Message
              </td>
            </tr>
            <tr>
              <td style="font-size:15px;line-height:22px;color:#111827;background:#f9fafb;border-radius:8px;padding:16px;">
                ${safeMessage}
              </td>
            </tr>
          </table>
        </td>
      </tr>
    </table>
  </body>
</html>`;
}

exports.submitFeedback = onCall(
    { secrets: [RESEND_API_KEY] },
    async (request) => {
        const auth = request.auth;
        if (!auth) {
            throw new HttpsError(
                'unauthenticated',
                'You must be signed in to send feedback.'
            );
        }

        // Validate inputs.
        const category = String(request.data?.category || '').trim();
        const message = String(request.data?.message || '').trim();
        const appVersion = String(request.data?.appVersion || '').trim().slice(0, 50);

        if (!ALLOWED_FEEDBACK_CATEGORIES.includes(category)) {
            throw new HttpsError('invalid-argument', 'Unknown feedback category.');
        }
        if (!message) {
            throw new HttpsError('invalid-argument', 'The message cannot be empty.');
        }
        if (message.length > MAX_FEEDBACK_LENGTH) {
            throw new HttpsError(
                'invalid-argument',
                `The message is too long (max ${MAX_FEEDBACK_LENGTH} characters).`
            );
        }

        // Reporter identity comes from the verified auth token (email is trusted);
        // the human-readable name/username are best-effort from the client.
        const reporterEmail = auth.token.email || '';
        const reporterName = String(request.data?.reporterName || '').trim().slice(0, 200);
        const reporterUserId = String(request.data?.reporterUserId || '').trim().slice(0, 200);

        // Archive the submission first so nothing is lost even if email delivery
        // fails. The Admin SDK bypasses Firestore security rules.
        const docRef = await db.collection('feedback').add({
            category,
            message,
            appVersion: appVersion || null,
            reporterAuthUid: auth.uid,
            reporterEmail,
            reporterName: reporterName || null,
            reporterUserId: reporterUserId || null,
            status: 'pending',
            createdAt: new Date(),
        });

        // Email the team inbox via Resend.
        const { Resend } = require('resend');
        const resend = new Resend(RESEND_API_KEY.value());

        const { error } = await resend.emails.send({
            from: FEEDBACK_FROM_EMAIL,
            to: FEEDBACK_TO_EMAIL,
            // Let the team reply straight to the user when an address is present.
            replyTo: reporterEmail || undefined,
            subject: `[Allim ${category}] from ${reporterName || reporterEmail || 'a user'}`,
            html: buildFeedbackEmailHtml({
                category, message, reporterName, reporterEmail, reporterUserId, appVersion,
            }),
            text:
                `New ${category} from the Allim app\n\n` +
                `From: ${reporterName || '—'}\n` +
                `Email: ${reporterEmail || '—'}\n` +
                `Username: ${reporterUserId || '—'}\n` +
                `App version: ${appVersion || '—'}\n\n` +
                `Message:\n${message}\n`,
        });

        if (error) {
            console.error('submitFeedback: Resend send failed', error);
            await docRef.update({ status: 'email_failed' }).catch(() => {});
            throw new HttpsError('internal', 'Could not send your feedback. Please try again.');
        }

        await docRef.update({ status: 'sent' }).catch(() => {});
        console.log(`submitFeedback: feedback ${docRef.id} sent (category="${category}")`);
        return { status: 'sent' };
    }
);

// ---------------------------------------------------------------------------
// 9. Nearby store search proxy (Places API)
//
// WHY THIS EXISTS
// ---------------
// The Android Add Store sheet searches nearby places by name (e.g. "Walmart")
// to add a store to the user's list. Anything shipped in the React Native
// bundle — including a Google Places API key — can be extracted from the APK,
// so we proxy the request through this callable instead. The key lives in
// Functions secrets and never reaches the device.
//
// Restrict the key in Google Cloud Console to the Places API only and set a
// daily quota even though the key is server-side; the Function itself runs
// under an authenticated callable so anonymous callers can't burn quota.
//
// Callable from the app via:
//   functions().httpsCallable('searchNearbyStores')({ query, latitude, longitude })
// ---------------------------------------------------------------------------

const PLACES_SEARCH_RADIUS_METERS = 20000;

function normalizeStoreId(name) {
    return name.toLowerCase().replace(/\s+/g, '-').replace(/[^a-z0-9-]/g, '');
}

function haversineMeters(a, b) {
    const R = 6371e3;
    const φ1 = (a.latitude * Math.PI) / 180;
    const φ2 = (b.latitude * Math.PI) / 180;
    const Δφ = ((b.latitude - a.latitude) * Math.PI) / 180;
    const Δλ = ((b.longitude - a.longitude) * Math.PI) / 180;
    const x =
        Math.sin(Δφ / 2) * Math.sin(Δφ / 2) +
        Math.cos(φ1) * Math.cos(φ2) * Math.sin(Δλ / 2) * Math.sin(Δλ / 2);
    return R * 2 * Math.atan2(Math.sqrt(x), Math.sqrt(1 - x));
}

exports.searchNearbyStores = onCall(
    { secrets: [GOOGLE_PLACES_API_KEY] },
    async (request) => {
        if (!request.auth) {
            throw new HttpsError(
                'unauthenticated',
                'You must be signed in to search for stores.'
            );
        }

        const { query, latitude, longitude } = request.data ?? {};
        if (!query || typeof query !== 'string' || !query.trim()) {
            throw new HttpsError('invalid-argument', 'query is required.');
        }
        if (typeof latitude !== 'number' || typeof longitude !== 'number') {
            throw new HttpsError(
                'invalid-argument',
                'latitude and longitude are required numbers.'
            );
        }

        const apiKey = GOOGLE_PLACES_API_KEY.value();
        if (!apiKey) {
            throw new HttpsError(
                'failed-precondition',
                'Places API key is not configured on the server.'
            );
        }

        const userLocation = { latitude, longitude };

        let response;
        try {
            response = await fetch(
                'https://places.googleapis.com/v1/places:searchText',
                {
                    method: 'POST',
                    headers: {
                        'Content-Type': 'application/json',
                        'X-Goog-Api-Key': apiKey,
                        'X-Goog-FieldMask':
                            'places.displayName,places.location',
                    },
                    body: JSON.stringify({
                        textQuery: query.trim(),
                        locationBias: {
                            circle: {
                                center: userLocation,
                                radius: PLACES_SEARCH_RADIUS_METERS,
                            },
                        },
                    }),
                }
            );
        } catch (err) {
            console.error('searchNearbyStores: fetch failed', err);
            throw new HttpsError('unavailable', 'Search request failed.');
        }

        if (!response.ok) {
            const body = await response.text().catch(() => '');
            console.error(
                `searchNearbyStores: Places API ${response.status} — ${body}`
            );
            throw new HttpsError(
                'internal',
                `Places API error (${response.status}).`
            );
        }

        const json = await response.json();
        const places = Array.isArray(json.places) ? json.places : [];

        // Group by normalized store name — each chain appears once with the
        // nearest distance and total location count, matching the iOS UX.
        const groups = new Map();
        // Every place individually too: the Android map puts a marker on each
        // branch, which the per-chain groups can't locate.
        const branches = [];
        for (const p of places) {
            const name = p?.displayName?.text;
            const loc = p?.location;
            if (
                !name ||
                !loc ||
                typeof loc.latitude !== 'number' ||
                typeof loc.longitude !== 'number'
            ) {
                continue;
            }
            branches.push({
                name,
                latitude: loc.latitude,
                longitude: loc.longitude,
            });
            const dist = haversineMeters(userLocation, loc);
            const id = normalizeStoreId(name);
            const existing = groups.get(id);
            if (existing) {
                existing.distances.push(dist);
            } else {
                groups.set(id, { displayName: name, distances: [dist] });
            }
        }

        const results = [];
        for (const [id, data] of groups.entries()) {
            results.push({
                id,
                name: data.displayName,
                nearestDistanceMeters: Math.min(...data.distances),
                locationCount: data.distances.length,
            });
        }
        results.sort(
            (a, b) => a.nearestDistanceMeters - b.nearestDistanceMeters
        );

        return { results, branches };
    }
);

// ---------------------------------------------------------------------------
// 10. OpenAI chat proxy (Smart Recipe / Smart Category)
//
// WHY THIS EXISTS
// ---------------
// The iOS app used to call the OpenAI API directly with a key read from
// Info.plist (injected from Secrets.xcconfig). Anything compiled into the app
// binary can be extracted from the shipped .ipa, so that key was effectively
// public and could be used to run up charges on the account. This callable
// keeps the key in Functions secrets (server-side only) and exposes just the
// narrow chat-completion the app needs, behind an authenticated caller.
//
// Callable from the app via:
//   Functions.functions().httpsCallable("openAIChat")
//     ({ messages: [{role, content}], temperature?, maxTokens?, model? })
// Returns: { content: <assistant message string> }
// ---------------------------------------------------------------------------

// The one model every AI request uses. gpt-4o-mini shuts down on Jan 14, 2027;
// OpenAI's deprecations page names gpt-6-luna as its replacement. Older app
// builds may still send model: 'gpt-4o-mini' — that is ignored and mapped here,
// so this server change alone moves every app version over.
const OPENAI_MODEL = 'gpt-6-luna';
// Only these models may be requested — prevents a caller from selecting an
// arbitrarily expensive model.
const ALLOWED_OPENAI_MODELS = [OPENAI_MODEL];
const OPENAI_MAX_MESSAGES = 40;
const OPENAI_MAX_TOTAL_CHARS = 24000; // ~ cap request size / cost
const OPENAI_MAX_OUTPUT_TOKENS = 1024;

// Per-user daily cap on AI calls (openAIChat + categorizeItems combined).
// A normal user makes a handful a day; this stops one account — or a script
// that signed up through the public web API key — from running up the bill.
const AI_DAILY_LIMIT_PER_USER = 60;

// Flip to true only after app builds that send App Check tokens are live and
// the App Check metrics page shows nearly all openAIChat traffic as verified.
// Turning it on earlier rejects every current app install.
const ENFORCE_APP_CHECK = false;

// Signed in AND email verified. Google / Apple sign-ins are always verified;
// email+password users must click the link (the apps already gate on this),
// so real users are unaffected while throwaway sign-ups are kept out.
function requireVerifiedUser(request) {
    if (!request.auth) {
        throw new HttpsError('unauthenticated', 'You must be signed in to use this feature.');
    }
    if (request.auth.token.email_verified !== true) {
        throw new HttpsError('permission-denied', 'Please verify your email to use this feature.');
    }
}

// Counts one AI call against the user's daily cap; throws once it is used up.
// aiUsage/* has no Firestore rule, so only this server code can read or write it.
async function consumeAiQuota(uid) {
    const day = new Date().toISOString().slice(0, 10); // UTC day
    const ref = db.collection('aiUsage').doc(`${uid}_${day}`);
    await db.runTransaction(async (tx) => {
        const snap = await tx.get(ref);
        const count = snap.exists ? snap.get('count') || 0 : 0;
        if (count >= AI_DAILY_LIMIT_PER_USER) {
            throw new HttpsError('resource-exhausted', 'Daily AI limit reached. Try again tomorrow.');
        }
        tx.set(ref, { uid, day, count: count + 1, updatedAt: FieldValue.serverTimestamp() }, { merge: true });
    });
}

exports.openAIChat = onCall(
    { secrets: [OPENAI_API_KEY], enforceAppCheck: ENFORCE_APP_CHECK, maxInstances: 5 },
    async (request) => {
        requireVerifiedUser(request);

        const {
            messages,
            temperature,
            maxTokens,
            model,
        } = request.data ?? {};

        // Validate messages.
        if (!Array.isArray(messages) || messages.length === 0) {
            throw new HttpsError('invalid-argument', 'messages must be a non-empty array.');
        }
        if (messages.length > OPENAI_MAX_MESSAGES) {
            throw new HttpsError('invalid-argument', 'Too many messages.');
        }
        let totalChars = 0;
        const sanitizedMessages = messages.map((m) => {
            const role = m && typeof m.role === 'string' ? m.role : '';
            const content = m && typeof m.content === 'string' ? m.content : '';
            if (!['system', 'user', 'assistant'].includes(role)) {
                throw new HttpsError('invalid-argument', 'Invalid message role.');
            }
            totalChars += content.length;
            return { role, content };
        });
        if (totalChars > OPENAI_MAX_TOTAL_CHARS) {
            throw new HttpsError('invalid-argument', 'Request is too large.');
        }

        // Validate/clamp tuning params.
        const chosenModel =
            typeof model === 'string' && ALLOWED_OPENAI_MODELS.includes(model)
                ? model
                : OPENAI_MODEL;
        const chosenTemperature =
            typeof temperature === 'number' && temperature >= 0 && temperature <= 2
                ? temperature
                : 0.7;
        const chosenMaxTokens =
            typeof maxTokens === 'number' && maxTokens > 0
                ? Math.min(Math.floor(maxTokens), OPENAI_MAX_OUTPUT_TOKENS)
                : OPENAI_MAX_OUTPUT_TOKENS;

        const apiKey = OPENAI_API_KEY.value();
        if (!apiKey) {
            throw new HttpsError(
                'failed-precondition',
                'OpenAI key is not configured on the server.'
            );
        }

        await consumeAiQuota(request.auth.uid);

        // Older app builds categorize items through this generic proxy. Send
        // those through the shared category memory too, so they stop paying
        // for items the memory already knows. Anything that isn't exactly that
        // request falls through to the plain proxy below.
        const legacyItems = legacyCategorizeItems(sanitizedMessages);
        if (legacyItems) {
            const categories = await categorizeForUser(
                request.auth.uid,
                legacyItems,
                apiKey
            );
            return { content: JSON.stringify(categories) };
        }

        const content = await requestOpenAICompletion(apiKey, {
            model: chosenModel,
            messages: sanitizedMessages,
            temperature: chosenTemperature,
            maxTokens: chosenMaxTokens,
        });
        return { content };
    }
);

// One chat completion. Throws HttpsError on any failure.
async function requestOpenAICompletion(apiKey, { model, messages, temperature, maxTokens }) {
    let response;
    try {
        response = await fetch('https://api.openai.com/v1/chat/completions', {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                Authorization: `Bearer ${apiKey}`,
            },
            // gpt-6-luna reasons by default (medium effort), and reasoning tokens
            // count against max_completion_tokens — with a 1024 cap that can
            // leave an empty reply. 'none' keeps these short tasks fast and
            // cheap. Newer models take max_completion_tokens, not max_tokens.
            // temperature is left out: the model page doesn't say it's
            // supported — test in the emulator and add it back if accepted.
            body: JSON.stringify({
                model,
                messages,
                reasoning_effort: 'none',
                max_completion_tokens: maxTokens,
            }),
        });
    } catch (err) {
        console.error('openAIChat: fetch failed', err);
        throw new HttpsError('unavailable', 'AI request failed.');
    }

    if (!response.ok) {
        const body = await response.text().catch(() => '');
        console.error(`openAIChat: OpenAI API ${response.status} — ${body}`);
        throw new HttpsError('internal', `AI service error (${response.status}).`);
    }

    const json = await response.json();
    const content = json?.choices?.[0]?.message?.content;
    if (typeof content !== 'string') {
        throw new HttpsError('internal', 'Unexpected AI response.');
    }
    return content;
}

// Models often wrap JSON replies in a markdown code fence despite being told
// not to. Strip it so the payload parses.
function stripCodeFences(content) {
    let cleaned = content.trim();
    if (!cleaned.startsWith('```')) {
        return cleaned;
    }
    const firstNewline = cleaned.indexOf('\n');
    if (firstNewline >= 0) {
        cleaned = cleaned.slice(firstNewline + 1);
    }
    if (cleaned.endsWith('```')) {
        cleaned = cleaned.slice(0, -3);
    }
    return cleaned.trim();
}

// The item titles of an older build's categorize request, or null.
function legacyCategorizeItems(messages) {
    if (
        messages.length !== 2 ||
        messages[0].role !== 'system' ||
        !messages[0].content.startsWith(categoryMemory.CATEGORIZE_PROMPT_PREFIX) ||
        messages[1].role !== 'user'
    ) {
        return null;
    }
    try {
        return categoryMemory.sanitizeTitles(JSON.parse(messages[1].content));
    } catch {
        return null;
    }
}

async function categorizeForUser(uid, titles, apiKey) {
    const askModel = async (batch) => {
        const content = await requestOpenAICompletion(apiKey, {
            model: OPENAI_MODEL,
            messages: [
                { role: 'system', content: categoryMemory.CATEGORIZE_PROMPT },
                { role: 'user', content: JSON.stringify(batch) },
            ],
            temperature: 0,
            maxTokens: Math.min(OPENAI_MAX_OUTPUT_TOKENS, 100 + 25 * batch.length),
        });
        const parsed = JSON.parse(stripCodeFences(content));
        if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
            throw new Error('Categorization reply was not a JSON object.');
        }
        return parsed;
    };
    try {
        return await categoryMemory.categorizeWithMemory({ db, uid, titles, askModel });
    } catch (err) {
        console.error('categorizeForUser failed', err);
        throw new HttpsError('unavailable', 'Categorization failed.');
    }
}

// ---------------------------------------------------------------------------
// 10b. Smart Category with shared memory (see categoryMemory.js)
//
// Callable from the app via:
//   httpsCallable("categorizeItems")({ items: ["Milk", "Paper towels"] })
// Returns: { categories: { "Milk": "Dairy", "Paper towels": "Household" } }
// keyed exactly by the titles sent. "Uncategorized" when nothing fits; a title
// is missing only when the AI request for it failed (worth retrying later).
// ---------------------------------------------------------------------------
exports.categorizeItems = onCall(
    { secrets: [OPENAI_API_KEY], enforceAppCheck: ENFORCE_APP_CHECK, maxInstances: 5 },
    async (request) => {
        requireVerifiedUser(request);
        const titles = categoryMemory.sanitizeTitles(request.data?.items);
        if (!titles) {
            throw new HttpsError(
                'invalid-argument',
                `items must be 1–${categoryMemory.MAX_ITEMS} strings.`
            );
        }
        const apiKey = OPENAI_API_KEY.value();
        if (!apiKey) {
            throw new HttpsError(
                'failed-precondition',
                'OpenAI key is not configured on the server.'
            );
        }
        await consumeAiQuota(request.auth.uid);
        const categories = await categorizeForUser(request.auth.uid, titles, apiKey);
        return { categories };
    }
);

// ---------------------------------------------------------------------------
// 11. One-time backfill: populate conversations.participantEmails
//
// WHY THIS EXISTS
// ---------------
// The strict Firestore rules (firestore.rules.pending) verify conversation
// membership using a `participantEmails` array. New app builds write this field
// on create; this callable backfills it onto conversations that predate that
// build so the strict rules can be deployed without breaking history. Run it
// ONCE (from an admin account) after most users are on the new build and BEFORE
// swapping in the strict rules. Safe to re-run — it is idempotent.
//
// Callable from an admin (owner) account via:
//   Functions.functions().httpsCallable("backfillMessagingIdentity")()
// ---------------------------------------------------------------------------

const ADMIN_EMAIL = 'kor3a5@gmail.com';

exports.backfillMessagingIdentity = onCall(async (request) => {
    if (!request.auth) {
        throw new HttpsError('unauthenticated', 'Sign in required.');
    }
    if (request.auth.token.email !== ADMIN_EMAIL) {
        throw new HttpsError('permission-denied', 'Admin only.');
    }

    // Build a username(docId) -> email map from the users collection.
    const usersSnap = await db.collection('users').get();
    const emailByUsername = new Map();
    usersSnap.forEach((doc) => {
        const email = doc.data().email;
        if (typeof email === 'string' && email) {
            emailByUsername.set(doc.id, email);
            emailByUsername.set(doc.id.toLowerCase(), email);
        }
    });

    const convSnap = await db.collection('conversations').get();
    let updated = 0;
    let skipped = 0;
    const BATCH_SIZE = 400;
    let batch = db.batch();
    let ops = 0;

    for (const doc of convSnap.docs) {
        const data = doc.data();
        const participantIds = Array.isArray(data.participantIds)
            ? data.participantIds
            : [];
        const emails = Array.from(
            new Set(
                participantIds
                    .map((u) => emailByUsername.get(u) || emailByUsername.get(String(u).toLowerCase()))
                    .filter((e) => typeof e === 'string' && e)
            )
        );

        // Skip if unchanged (idempotent re-runs).
        const existing = Array.isArray(data.participantEmails)
            ? data.participantEmails
            : null;
        const unchanged =
            existing &&
            existing.length === emails.length &&
            emails.every((e) => existing.includes(e));
        if (unchanged) {
            skipped += 1;
            continue;
        }

        batch.update(doc.ref, { participantEmails: emails });
        ops += 1;
        updated += 1;
        if (ops >= BATCH_SIZE) {
            await batch.commit();
            batch = db.batch();
            ops = 0;
        }
    }
    if (ops > 0) await batch.commit();

    console.log(`backfillMessagingIdentity: updated=${updated}, skipped=${skipped}`);
    return { updated, skipped, total: convSnap.size };
});

// ---------------------------------------------------------------------------
// 12. Logo.dev Brand Search proxy
//
// WHY THIS EXISTS
// ---------------
// The Logo.dev Brand Search API requires a SECRET key. Previously the app called
// api.logo.dev/search directly with that secret in Info.plist, which meant the
// secret shipped in the .ipa and could be extracted to run up the Logo.dev bill.
// This callable holds the secret server-side (Functions secrets) and returns
// only the resolved domain, so the client never sees it. The publishable
// LOGO_DEV_TOKEN stays in the app for building the img.logo.dev image URL.
//
// Callable from any signed-in user:
//   Functions.functions().httpsCallable("logoBrandSearch").call(["query": name])
// Returns { domain: string|null, name: string|null }.
// ---------------------------------------------------------------------------

const LOGO_SEARCH_MAX_QUERY_CHARS = 200;

// Words that carry no identity, so they must not earn a candidate any credit.
const LOGO_SEARCH_STOPWORDS = new Set([
    'the', 'a', 'an', 'of', 'and', 'at', 'in', 'on', 'for', 'to', 'by',
]);

// Store-format and legal-entity words. A candidate is allowed to be missing these
// and still be the same business ("Walmart" is "Walmart Supercenter"). Words that
// are part of a business's actual identity — "market", "bakery", "cafe" — are
// deliberately absent: "Zion" is not "Zion Market".
const LOGO_SEARCH_QUALIFIERS = new Set([
    'supercenter', 'supercentre', 'superstore', 'supermarket', 'express',
    'neighborhood', 'wholesale', 'warehouse', 'store', 'stores', 'shop',
    'location', 'locations', 'inc', 'llc', 'ltd', 'limited', 'co', 'corp',
    'corporation', 'company', 'group', 'holdings',
]);

/**
 * Reduce a business name to comparable identity tokens.
 * "Claro's Italian Markets" -> ["claros", "italian", "markets"]
 * "85°C Bakery Cafe"        -> ["85c", "bakery", "cafe"]
 *
 * Apostrophes and symbols are removed rather than split on, so the possessive stays
 * attached ("claros") — which is what keeps it distinct from the unrelated brand
 * "Claro" — while spaces, hyphens and slashes separate words.
 */
function logoSearchTokens(value) {
    return String(value || '')
        .toLowerCase()
        .replace(/&/g, ' and ')
        .replace(/[\s\-_/]+/g, ' ')
        .replace(/[^a-z0-9 ]+/g, '')
        .trim()
        .split(' ')
        .filter((token) => token && !LOGO_SEARCH_STOPWORDS.has(token));
}

/**
 * How well a Brand Search candidate's name matches the store we asked about, as a
 * 0..1 score over exact token overlap (Jaccard).
 *
 * Exact tokens only, deliberately: fuzzy matching would treat "claro" and "claros"
 * as the same word, which is precisely the confusion this is here to prevent.
 */
function logoNameScore(queryTokens, candidateTokens) {
    if (!queryTokens.length || !candidateTokens.length) return 0;

    const candidateSet = new Set(candidateTokens);
    const querySet = new Set(queryTokens);
    let shared = 0;
    for (const token of querySet) {
        if (candidateSet.has(token)) shared += 1;
    }
    if (!shared) return 0;

    const unionSize = new Set([...querySet, ...candidateSet]).size;
    return shared / unionSize;
}

/**
 * Picks the best Brand Search result for a store name, or null when nothing is a
 * convincing match.
 *
 * Logo.dev ranks by brand prominence, so the top hit for a small local business is
 * routinely a big unrelated brand with a similar name — searching "Claro's Italian
 * Markets" surfaces the telecom "Claro" first. A confidently wrong logo is worse
 * than no logo, so a candidate is only accepted when its name accounts for every
 * identity word in the store's name; the score is used to rank the ones that do.
 */
function pickLogoSearchMatch(results, query) {
    if (!Array.isArray(results) || !results.length) return null;

    const queryTokens = logoSearchTokens(query);
    if (!queryTokens.length) return null;
    const queryJoined = queryTokens.join('');

    let best = null;

    for (const candidate of results.slice(0, 10)) {
        if (!candidate || typeof candidate.domain !== 'string' || !candidate.domain) {
            continue;
        }

        const candidateTokens = logoSearchTokens(candidate.name);
        const candidateSet = new Set(candidateTokens);

        // Every identity word in the store's name must be accounted for, either by
        // the candidate's name or by being a store-format word it can safely omit.
        const unmatched = queryTokens.filter((token) => !candidateSet.has(token));
        const shared = queryTokens.length - unmatched.length;
        const accounted = unmatched.every((token) => LOGO_SEARCH_QUALIFIERS.has(token));
        if (!shared || !accounted) continue;

        let score = logoNameScore(queryTokens, candidateTokens);

        // The domain's own label is corroborating evidence that this is the store's
        // real site ("zionmarket.com" for "Zion Market"), used to rank candidates.
        const label = candidate.domain.split('.')[0].replace(/[^a-z0-9]/gi, '').toLowerCase();
        if (label && (label === queryJoined || queryTokens.includes(label))) {
            score += 0.25;
        }

        if (!best || score > best.score) {
            best = { candidate, score };
        }
    }

    return best ? { ...best.candidate, score: best.score } : null;
}

exports.logoBrandSearch = onCall(
    { secrets: [LOGO_DEV_SECRET_KEY] },
    async (request) => {
        if (!request.auth) {
            throw new HttpsError(
                'unauthenticated',
                'You must be signed in to use this feature.'
            );
        }

        const query =
            request.data && typeof request.data.query === 'string'
                ? request.data.query.trim()
                : '';
        if (!query) {
            throw new HttpsError('invalid-argument', 'query must be a non-empty string.');
        }
        if (query.length > LOGO_SEARCH_MAX_QUERY_CHARS) {
            throw new HttpsError('invalid-argument', 'query is too long.');
        }

        const secretKey = LOGO_DEV_SECRET_KEY.value();
        if (!secretKey) {
            throw new HttpsError(
                'failed-precondition',
                'Logo.dev secret key is not configured on the server.'
            );
        }

        const url = `https://api.logo.dev/search?q=${encodeURIComponent(query)}`;

        let response;
        try {
            response = await fetch(url, {
                headers: { Authorization: `Bearer ${secretKey}` },
            });
        } catch (err) {
            console.error('logoBrandSearch: fetch failed', err);
            throw new HttpsError('unavailable', 'Logo search failed.');
        }

        if (!response.ok) {
            const body = await response.text().catch(() => '');
            console.error(`logoBrandSearch: Logo.dev API ${response.status} — ${body}`);
            throw new HttpsError('internal', `Logo service error (${response.status}).`);
        }

        let results;
        try {
            results = await response.json();
        } catch (err) {
            console.error('logoBrandSearch: bad JSON', err);
            throw new HttpsError('internal', 'Unexpected logo response.');
        }

        // Never hand back Logo.dev's top hit unchecked — see pickLogoSearchMatch.
        const match = pickLogoSearchMatch(results, query);
        if (!match) {
            console.log(
                `logoBrandSearch: no confident match for "${query}" ` +
                `(${Array.isArray(results) ? results.length : 0} result(s) rejected)`
            );
            return { domain: null, name: null };
        }

        const name = typeof match.name === 'string' ? match.name : null;
        return { domain: match.domain, name };
    }
);

// Store counts behind the free-tier store limit (see storeCounts.js).
const storeCounts = require('./storeCounts');
exports.syncUserStoreCount = storeCounts.syncUserStoreCount;
exports.backfillUserStoreCounts = storeCounts.backfillUserStoreCounts;
