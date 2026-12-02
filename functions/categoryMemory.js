// ---------------------------------------------------------------------------
// Shared category memory for Smart Category
//
// Every reminder used to cost one OpenAI request to categorize. Most items are
// things another user has already added ("Milk", "Eggs", "Paper towels"), so
// the model's answer is remembered in item_category_memory, keyed by a
// normalized item name and shared by all users. OpenAI is asked only about
// names the memory doesn't know yet.
//
// Only the model's answer is remembered. A user moving an item into a custom
// category (or any other category) changes their list, never this memory: the
// apps don't write here, and firestore.rules denies clients read and write.
//
// Poisoning: item titles are model input, so a crafted list could talk the
// model into a wrong answer for an ordinary item. An answer is therefore
// reused only for the user who got it until a second, different user gets the
// same answer from the model on their own. From then on everyone gets it.
// ---------------------------------------------------------------------------
const { FieldValue } = require('firebase-admin/firestore');

const MEMORY_COLLECTION = 'item_category_memory';
// Bump when CATEGORIES or CATEGORIZE_PROMPT changes, so stale answers are
// re-asked instead of served.
const MEMORY_VERSION = 1;
// Distinct users who must get the same answer before it is shared with all.
const CONFIRMATIONS_NEEDED = 2;

const MAX_ITEMS = 60;
const MAX_TITLE_CHARS = 200;
// Longer names are sentences ("call mom about the party"), which rarely repeat
// across users and may be personal, so they are categorized but not remembered.
const MAX_KEY_CHARS = 60;
const MAX_KEY_WORDS = 5;
// Keeps each model reply well inside its output-token cap.
const MODEL_BATCH_SIZE = 25;

const UNCATEGORIZED = 'Uncategorized';
const CATEGORIES = [
    'Produce', 'Dairy', 'Meat & Seafood', 'Bakery', 'Beverages',
    'Snacks', 'Frozen', 'Canned Goods', 'Condiments & Sauces', 'Grains & Pasta',
    'Household', 'Personal Care', 'Baby', 'Pet', 'Health', 'Electronics',
    'Clothing', 'Office & Stationery', 'Furniture', 'Hardware & Tools',
    'Home & Kitchen', 'Toys & Games', 'Sports & Outdoors', 'Automotive',
    'Garden & Outdoor', 'Books & Media', 'Craft & Hobby',
];

// Same prompt the iOS, Android and web apps used to send through openAIChat.
const CATEGORIZE_PROMPT =
    'You categorize shopping/reminder items into store aisle categories. ' +
    'Given a JSON array of item names, return a JSON object mapping each item to exactly one category. ' +
    `Use these categories when they fit: ${CATEGORIES.join(', ')}. ` +
    'These items are not limited to groceries — categorize everyday non-food items too ' +
    '(e.g. "pencil" and "paper" are Office & Stationery, "desk" is Furniture, "screwdriver" is Hardware & Tools). ' +
    'Only map an item to "Uncategorized" as a last resort when it genuinely fits none of the categories above. ' +
    'Return ONLY the JSON object, no other text.';

// How older app builds' categorize requests to openAIChat are recognized.
const CATEGORIZE_PROMPT_PREFIX =
    'You categorize shopping/reminder items into store aisle categories.';

// Plural and singular of the last word land on the same key, so "Eggs" finds
// what "egg" taught. Only plain English words; anything else is kept as is.
function singular(word) {
    if (!/^[a-z]+$/.test(word) || word.length <= 3) {
        return word;
    }
    if (/(ss|us|is)$/.test(word)) {
        return word; // glass, hummus, asparagus
    }
    if (word.endsWith('ies')) {
        return word.slice(0, -1); // berries -> berrie, cookies -> cookie
    }
    if (/[^aeiou]y$/.test(word)) {
        return `${word.slice(0, -1)}ie`; // berry -> berrie, so both meet
    }
    if (/(ch|sh|x|z|ss)es$/.test(word)) {
        return word.slice(0, -2); // peaches, dishes, boxes, glasses
    }
    if (word.endsWith('oes')) {
        return word.slice(0, -2); // tomatoes, potatoes
    }
    if (word.endsWith('s')) {
        return word.slice(0, -1);
    }
    return word;
}

// The memory key for an item title: case, punctuation, a leading count and a
// trailing plural don't matter. "2 x Bananas!" and "banana" share a key.
function memoryKey(title) {
    if (typeof title !== 'string') {
        return '';
    }
    let key = title
        .normalize('NFKC')
        .toLowerCase()
        .replace(/['’]/g, '')
        .replace(/[^\p{L}\p{N}]+/gu, ' ')
        .trim()
        .replace(/^\d+(?: x)? (?=\p{L})/u, '');
    const words = key.split(' ').filter(Boolean);
    if (words.length === 0) {
        return '';
    }
    words[words.length - 1] = singular(words[words.length - 1]);
    key = words.join(' ');
    return key;
}

function isRememberable(key) {
    return (
        key.length > 0 &&
        key.length <= MAX_KEY_CHARS &&
        key.split(' ').length <= MAX_KEY_WORDS
    );
}

// Whether a stored entry may answer for this user.
function canServe(entry, uid) {
    if (!entry || entry.v !== MEMORY_VERSION || !CATEGORIES.includes(entry.category)) {
        return false;
    }
    if (entry.confirmed === true) {
        return true;
    }
    return Array.isArray(entry.uids) && entry.uids.includes(uid);
}

// The document to write after the model answered `category` for this user.
function learnedEntry(existing, category, uid, title) {
    const now = FieldValue.serverTimestamp();
    const agrees =
        existing && existing.v === MEMORY_VERSION && existing.category === category;
    if (!agrees) {
        // New name, stale version, or the model now disagrees with an
        // unconfirmed answer: start over from this answer.
        return {
            v: MEMORY_VERSION,
            category,
            title,
            uids: [uid],
            confirmed: CONFIRMATIONS_NEEDED <= 1,
            hits: 0,
            createdAt: now,
            updatedAt: now,
        };
    }
    const priorUids = Array.isArray(existing.uids) ? existing.uids : [];
    const uids = priorUids.includes(uid)
        ? priorUids
        : [...priorUids, uid].slice(0, CONFIRMATIONS_NEEDED);
    return {
        ...existing,
        uids,
        confirmed: existing.confirmed === true || uids.length >= CONFIRMATIONS_NEEDED,
        updatedAt: now,
    };
}

function chunk(list, size) {
    const chunks = [];
    for (let i = 0; i < list.length; i += size) {
        chunks.push(list.slice(i, i + size));
    }
    return chunks;
}

// Turns caller input into a clean list of titles, or null when it isn't one.
function sanitizeTitles(items) {
    if (!Array.isArray(items) || items.length === 0 || items.length > MAX_ITEMS) {
        return null;
    }
    if (!items.every((item) => typeof item === 'string')) {
        return null;
    }
    return items.map((item) => item.slice(0, MAX_TITLE_CHARS));
}

/**
 * Categorizes `titles` for user `uid`, from memory where it can and from
 * `askModel` (titles -> {title: category}) for the rest, and remembers what the
 * model answers. Returns {title: category} for every title, keyed exactly as
 * given; a title nobody could place maps to "Uncategorized".
 *
 * Throws only when the model was needed for everything and failed.
 */
async function categorizeWithMemory({ db, uid, titles, askModel }) {
    const result = {};
    const titlesByKey = new Map();
    const unrememberable = [];

    for (const title of titles) {
        const key = memoryKey(title);
        if (!key) {
            result[title] = UNCATEGORIZED;
        } else if (!isRememberable(key)) {
            unrememberable.push(title);
        } else {
            if (!titlesByKey.has(key)) {
                titlesByKey.set(key, []);
            }
            titlesByKey.get(key).push(title);
        }
    }

    const keys = [...titlesByKey.keys()];
    const refs = keys.map((key) => db.collection(MEMORY_COLLECTION).doc(key));
    const snaps = refs.length > 0 ? await db.getAll(...refs) : [];

    const hitRefs = [];
    const misses = []; // { key, ref, existing }
    snaps.forEach((snap, i) => {
        const entry = snap.exists ? snap.data() : null;
        if (canServe(entry, uid)) {
            titlesByKey.get(keys[i]).forEach((title) => {
                result[title] = entry.category;
            });
            hitRefs.push(refs[i]);
        } else {
            misses.push({ key: keys[i], ref: refs[i], existing: entry });
        }
    });

    // One representative title per unknown key, plus the long ones.
    const toAsk = [...misses.map((m) => titlesByKey.get(m.key)[0]), ...unrememberable];
    const answers = new Map(); // memoryKey -> category
    let modelFailures = 0;
    const batches = chunk(toAsk, MODEL_BATCH_SIZE);
    for (const batch of batches) {
        try {
            const mapping = await askModel(batch);
            for (const [echoed, category] of Object.entries(mapping)) {
                if (typeof category === 'string' && category.trim()) {
                    answers.set(memoryKey(echoed), category.trim());
                }
            }
        } catch (err) {
            modelFailures++;
            console.error('categorizeWithMemory: model request failed', err);
        }
    }
    if (batches.length > 0 && modelFailures === batches.length && hitRefs.length === 0) {
        throw new Error('Categorization is unavailable.');
    }

    const writes = [];
    for (const { key, ref, existing } of misses) {
        const category = answers.get(key);
        const keyTitles = titlesByKey.get(key);
        if (!category) {
            continue; // its batch failed; the app retries later
        }
        keyTitles.forEach((title) => {
            result[title] = category;
        });
        if (CATEGORIES.includes(category)) {
            writes.push(ref.set(learnedEntry(existing, category, uid, keyTitles[0])));
        }
    }
    for (const title of unrememberable) {
        const category = answers.get(memoryKey(title));
        if (category) {
            result[title] = category;
        }
    }
    for (const ref of hitRefs) {
        writes.push(
            ref.update({ hits: FieldValue.increment(1), lastUsedAt: FieldValue.serverTimestamp() })
        );
    }

    // Remembering is best-effort: a failed write costs a future model call,
    // not this answer.
    const settled = await Promise.allSettled(writes);
    settled
        .filter((s) => s.status === 'rejected')
        .forEach((s) => console.error('categorizeWithMemory: memory write failed', s.reason));

    for (const title of titles) {
        if (!(title in result) && modelFailures === 0) {
            result[title] = UNCATEGORIZED;
        }
    }
    return result;
}

module.exports = {
    CATEGORIES,
    CATEGORIZE_PROMPT,
    CATEGORIZE_PROMPT_PREFIX,
    MAX_ITEMS,
    MEMORY_COLLECTION,
    UNCATEGORIZED,
    categorizeWithMemory,
    memoryKey,
    sanitizeTitles,
};
