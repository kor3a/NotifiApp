// The shared Smart Category memory in functions/categoryMemory.js, against an
// in-memory stand-in for Firestore and a fake model. No emulator needed:
//   node --test categoryMemory.test.js
const {createRequire} = require('node:module');
const {join} = require('node:path');
const {test} = require('node:test');
const assert = require('node:assert/strict');

const requireFromFunctions = createRequire(join(__dirname, '../functions/index.js'));
const {categorizeWithMemory, memoryKey, MEMORY_COLLECTION} =
  requireFromFunctions('./categoryMemory.js');

function fakeDb() {
  const docs = new Map();
  const ref = key => ({
    key,
    async set(data) {
      docs.set(key, {...data});
    },
    async update(fields) {
      docs.set(key, {...docs.get(key), ...fields});
    },
  });
  return {
    docs,
    collection(name) {
      assert.equal(name, MEMORY_COLLECTION);
      return {doc: ref};
    },
    async getAll(...refs) {
      return refs.map(r => ({exists: docs.has(r.key), data: () => docs.get(r.key)}));
    },
  };
}

// Answers from a fixed table and records every title it was asked about.
function fakeModel(table) {
  const asked = [];
  const askModel = async batch => {
    asked.push(...batch);
    return Object.fromEntries(batch.map(t => [t, table[t.toLowerCase()] ?? 'Uncategorized']));
  };
  return {asked, askModel};
}

const TABLE = {milk: 'Dairy', 'paper towels': 'Household', 'eggs': 'Dairy', egg: 'Dairy'};

test('memory keys ignore case, punctuation, counts and plurals', () => {
  assert.equal(memoryKey('  Milk! '), 'milk');
  assert.equal(memoryKey('2 x Bananas'), 'banana');
  assert.equal(memoryKey('Eggs'), memoryKey('egg'));
  assert.equal(memoryKey('Berries'), memoryKey('berry'));
  assert.equal(memoryKey('Cookies'), memoryKey('cookie'));
  assert.equal(memoryKey('Tomatoes'), memoryKey('tomato'));
  assert.equal(memoryKey('Peaches'), memoryKey('peach'));
  assert.equal(memoryKey('Annie’s Mac'), "annies mac");
  assert.equal(memoryKey('Glass'), 'glass');
  assert.equal(memoryKey('Hummus'), 'hummus');
  assert.equal(memoryKey('우유'), '우유');
  assert.equal(memoryKey('!!!'), '');
});

test('an item is asked about once per user, then remembered', async () => {
  const db = fakeDb();
  const model = fakeModel(TABLE);

  const first = await categorizeWithMemory({db, uid: 'a', titles: ['Milk'], askModel: model.askModel});
  assert.deepEqual(first, {Milk: 'Dairy'});
  assert.deepEqual(model.asked, ['Milk']);

  const again = await categorizeWithMemory({db, uid: 'a', titles: ['milk'], askModel: model.askModel});
  assert.deepEqual(again, {milk: 'Dairy'});
  assert.deepEqual(model.asked, ['Milk'], 'same user must not pay twice');
});

test('a second user confirms the answer, after which everyone gets it free', async () => {
  const db = fakeDb();
  const model = fakeModel(TABLE);

  await categorizeWithMemory({db, uid: 'a', titles: ['Eggs'], askModel: model.askModel});
  await categorizeWithMemory({db, uid: 'b', titles: ['egg'], askModel: model.askModel});
  assert.equal(model.asked.length, 2, 'unconfirmed answers are not shared');
  assert.equal(db.docs.get('egg').confirmed, true);

  const third = await categorizeWithMemory({db, uid: 'c', titles: ['EGGS'], askModel: model.askModel});
  assert.deepEqual(third, {EGGS: 'Dairy'});
  assert.equal(model.asked.length, 2, 'confirmed answers cost nothing');
  assert.equal(db.docs.get('egg').hits !== undefined, true);
});

test('a disagreeing answer replaces an unconfirmed one instead of confirming it', async () => {
  const db = fakeDb();
  await categorizeWithMemory({
    db, uid: 'attacker', titles: ['Milk'],
    askModel: async () => ({Milk: 'Automotive'}),
  });
  await categorizeWithMemory({db, uid: 'b', titles: ['Milk'], askModel: fakeModel(TABLE).askModel});
  const entry = db.docs.get('milk');
  assert.equal(entry.category, 'Dairy');
  assert.equal(entry.confirmed, false);
  assert.deepEqual(entry.uids, ['b']);
});

test('"Uncategorized", made-up categories and long titles are never remembered', async () => {
  const db = fakeDb();
  const long = 'call mom about the birthday party on friday';
  const result = await categorizeWithMemory({
    db, uid: 'a', titles: ['Zorblax', 'Widget', long],
    askModel: async batch => ({Zorblax: 'Uncategorized', Widget: 'Gadgets', [batch[2]]: 'Household'}),
  });
  assert.deepEqual(result, {Zorblax: 'Uncategorized', Widget: 'Gadgets', [long]: 'Household'});
  assert.equal(db.docs.size, 0);
});

test('only memory misses go to the model, and hits survive a model failure', async () => {
  const db = fakeDb();
  const model = fakeModel(TABLE);
  await categorizeWithMemory({db, uid: 'a', titles: ['Milk'], askModel: model.askModel});

  const result = await categorizeWithMemory({
    db, uid: 'a', titles: ['Milk', 'Paper towels'],
    askModel: async () => {
      throw new Error('down');
    },
  });
  assert.deepEqual(result, {Milk: 'Dairy'}, 'failed items are left out so the app retries them');

  await assert.rejects(
    categorizeWithMemory({db, uid: 'a', titles: ['Paper towels'], askModel: async () => {
      throw new Error('down');
    }}),
  );
});

test('duplicate titles in one request cost one model question', async () => {
  const db = fakeDb();
  const model = fakeModel(TABLE);
  const result = await categorizeWithMemory({
    db, uid: 'a', titles: ['Egg', 'eggs', 'EGGS!'], askModel: model.askModel,
  });
  assert.deepEqual(result, {Egg: 'Dairy', eggs: 'Dairy', 'EGGS!': 'Dairy'});
  assert.deepEqual(model.asked, ['Egg']);
});
