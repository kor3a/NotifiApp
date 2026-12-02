// ---------------------------------------------------------------------------
// Allim's lists, items and recipes, as one signed-in user sees them.
//
// This server writes with the Admin SDK, which ignores firestore.rules, so the
// checks the rules would make happen here instead: every store is looked up
// from the caller's own user_stores, every item must live under one of those
// stores, and a store shared with "view" permission is read-only.
//
// Field names and write shapes follow the apps exactly (see
// AllimAndroid/src/services/reminderService.ts, recipeService.ts and
// storeService.ts, and the iOS ReminderViewModel / ReminderToggleService), so
// anything changed here looks the same as a change made on a phone:
//   - timestamps are epoch seconds (iOS drops reminders with anything else)
//   - order and sortOrder are both written (Android reads one, iOS the other)
//   - edits to a shared reminder fan out to every copy with its sharedReminderId
//   - edits stamp lastEditedBy / lastEditedById / lastEditedAt
//   - deleting a checked-off reminder first copies it into reminder_history
// ---------------------------------------------------------------------------
import { FieldValue, type DocumentData, type DocumentSnapshot, type Firestore } from 'firebase-admin/firestore';
import type { AllimUser } from './auth';

export const FREE_STORE_LIMIT = 5;
export const MAX_ITEMS_PER_CALL = 100;

export type Permission = 'owner' | 'edit' | 'view';

/** A mistake the AI can fix by calling again differently. Shown to it as-is. */
export class ToolError extends Error {}

export interface StoreInfo {
  /** The user_store document ID. Stable; pass it back as `store`. */
  storeId: string;
  name: string;
  permission: Permission;
  /** Items still to get: unchecked, or flagged out of stock. */
  itemsToGet: number;
  sharedWith: string[];
  sharedBy: string | null;
  smartCategory: boolean;
}

interface Store extends StoreInfo {
  /** Where this store's reminders live: own ID, or the owner's for a share. */
  reminderStoreId: string;
  catalogId: string;
}

export interface Item {
  itemId: string;
  title: string;
  checked: boolean;
  quantity: number | null;
  category: string | null;
  outOfStock: boolean;
  addedBy: string | null;
}

export interface Recipe {
  recipeId: string;
  name: string;
  ingredients: string[];
}

export interface NewItem {
  title: string;
  quantity?: number | null;
  category?: string | null;
}

const nowSeconds = () => Date.now() / 1000;
const normalize = (title: string) => title.trim().toLowerCase();

function normalizeStoreName(name: string): string {
  return name.toLowerCase().replace(/\s+/g, '-').replace(/[^a-z0-9-]/g, '');
}

function positionOf(data: DocumentData): number {
  const value = data.order ?? data.sortOrder;
  return typeof value === 'number' ? value : 0;
}

function isActive(data: DocumentData): boolean {
  return data.isOutOfStock === true || data.isDone !== true;
}

function toItem(doc: DocumentSnapshot): Item {
  const d = doc.data() ?? {};
  return {
    itemId: doc.id,
    title: typeof d.title === 'string' ? d.title : '',
    checked: d.isDone === true,
    quantity: typeof d.quantity === 'number' ? d.quantity : null,
    category: typeof d.category === 'string' && d.category ? d.category : null,
    outOfStock: d.isOutOfStock === true,
    addedBy: typeof d.sharedFrom === 'string' ? d.sharedFrom : null,
  };
}

// Picks one entry by ID, exact name, or a name containing the text — the way a
// person would refer to it ("costco", "Trader Joe's"). Ambiguity is an error
// that lists the candidates, so the AI can ask the user or pick by ID.
function pick<T extends { name: string }>(
  entries: T[],
  ref: string,
  idOf: (entry: T) => string,
  kind: string,
): T {
  const wanted = ref.trim();
  const lower = wanted.toLowerCase();
  const byId = entries.find(e => idOf(e) === wanted);
  if (byId) return byId;

  const exact = entries.filter(e => e.name.trim().toLowerCase() === lower);
  if (exact.length === 1) return exact[0];

  const partial = exact.length > 1 ? exact : entries.filter(e => e.name.toLowerCase().includes(lower));
  if (partial.length === 1) return partial[0];

  const names = (partial.length > 1 ? partial : entries).map(e => `"${e.name}" (${idOf(e)})`);
  if (partial.length > 1) {
    throw new ToolError(`More than one ${kind} matches "${ref}": ${names.join(', ')}. Pass the ID instead.`);
  }
  throw new ToolError(
    entries.length === 0
      ? `This user has no ${kind}s yet.`
      : `No ${kind} matches "${ref}". The user's ${kind}s are: ${names.join(', ')}.`,
  );
}

export class AllimData {
  private storesPromise: Promise<Store[]> | null = null;

  constructor(
    private readonly db: Firestore,
    private readonly user: AllimUser,
    private readonly deletePhotos: (urls: string[]) => Promise<void> = async () => {},
  ) {}

  // ─── Stores ───────────────────────────────────────────────────────────────

  private stores(): Promise<Store[]> {
    this.storesPromise ??= this.loadStores();
    return this.storesPromise;
  }

  private async loadStores(): Promise<Store[]> {
    const snap = await this.db.collection('user_stores').where('userId', '==', this.user.userId).get();
    const docs = [...snap.docs].sort(
      (a, b) => (a.data().sortOrder ?? 0) - (b.data().sortOrder ?? 0),
    );

    // The user_store's own storeName is what the apps show; the global catalog
    // is only a fallback for very old documents without one.
    const missingNames = docs.filter(d => typeof d.data().storeName !== 'string' && d.data().storeId);
    const catalog = new Map<string, string>();
    if (missingNames.length > 0) {
      const refs = missingNames.map(d => this.db.collection('stores').doc(d.data().storeId));
      for (const c of await this.db.getAll(...refs)) {
        if (typeof c.data()?.name === 'string') catalog.set(c.id, c.data()!.name);
      }
    }

    const stores = docs.map(doc => {
      const d = doc.data();
      // No permission field means the user created it: owner, as both apps assume.
      const permission: Permission = d.permission === 'edit' || d.permission === 'view' ? d.permission : 'owner';
      const reminderStoreId =
        permission === 'owner' ? doc.id : d.sourceUserStoreId ?? d.sharedStoreGroupId ?? doc.id;
      return {
        storeId: doc.id,
        name: d.storeName ?? catalog.get(d.storeId) ?? d.storeId ?? 'Untitled',
        permission,
        itemsToGet: 0,
        sharedWith: Array.isArray(d.sharedWith) ? d.sharedWith.filter((n: unknown) => typeof n === 'string') : [],
        sharedBy: typeof d.sharedFromName === 'string' && d.sharedFromName ? d.sharedFromName : null,
        smartCategory: d.smartCategoryEnabled === true,
        reminderStoreId,
        catalogId: d.storeId ?? doc.id,
      } satisfies Store;
    });

    await Promise.all(
      stores.map(async store => {
        const reminders = await this.db
          .collection('reminders')
          .where('userStoreId', '==', store.reminderStoreId)
          .get();
        store.itemsToGet = reminders.docs.filter(r => isActive(r.data())).length;
      }),
    );
    return stores;
  }

  private publicStore(store: Store): StoreInfo {
    const { reminderStoreId: _r, catalogId: _c, ...info } = store;
    return info;
  }

  async listStores(): Promise<StoreInfo[]> {
    return (await this.stores()).map(s => this.publicStore(s));
  }

  private async findStore(ref: string): Promise<Store> {
    return pick(await this.stores(), ref, s => s.storeId, 'store');
  }

  private requireEditable(store: Store): void {
    if (store.permission === 'view') {
      throw new ToolError(
        `"${store.name}" was shared with this user as view-only${store.sharedBy ? ` by ${store.sharedBy}` : ''}, so its items can't be changed.`,
      );
    }
  }

  async addStore(name: string): Promise<{ store: StoreInfo; created: boolean }> {
    const storeName = name.trim();
    const catalogId = normalizeStoreName(storeName);
    if (!catalogId) throw new ToolError('A store needs a name with at least one letter or number.');

    const stores = await this.stores();
    const existing = stores.find(
      s => s.permission === 'owner' && (s.catalogId === catalogId || s.name.toLowerCase() === storeName.toLowerCase()),
    );
    if (existing) return { store: this.publicStore(existing), created: false };

    // Same limit the rules enforce: they count user_stores via the count kept
    // by syncUserStoreCount, which includes shares, as this count does.
    const owned = await this.db.collection('user_stores').where('userId', '==', this.user.userId).get();
    if (!this.user.isPremium && owned.size >= FREE_STORE_LIMIT) {
      throw new ToolError(
        `The free Allim plan allows ${FREE_STORE_LIMIT} stores and this user already has ${owned.size}. ` +
          'They can upgrade to Premium in the Allim app, or add the items to one of their existing stores.',
      );
    }
    const maxOrder = owned.docs.reduce((max, d) => Math.max(max, d.data().sortOrder ?? 0), -1);

    const ref = await this.db.collection('user_stores').add({
      userId: this.user.userId,
      userEmail: this.user.email,
      storeId: catalogId,
      storeName,
      permission: 'owner',
      sortOrder: maxOrder + 1,
      addedAt: nowSeconds(),
    });
    this.storesPromise = null;
    return {
      store: {
        storeId: ref.id,
        name: storeName,
        permission: 'owner',
        itemsToGet: 0,
        sharedWith: [],
        sharedBy: null,
        smartCategory: false,
      },
      created: true,
    };
  }

  // ─── Items ────────────────────────────────────────────────────────────────

  async getItems(storeRef: string, includeChecked: boolean): Promise<{ store: StoreInfo; items: Item[] }> {
    const store = await this.findStore(storeRef);
    const snap = await this.db.collection('reminders').where('userStoreId', '==', store.reminderStoreId).get();
    const docs = [...snap.docs].sort((a, b) => positionOf(a.data()) - positionOf(b.data()));
    const items = docs.map(toItem).filter(item => includeChecked || !item.checked || item.outOfStock);
    return { store: this.publicStore(store), items };
  }

  private editStamp(): Record<string, unknown> {
    return { lastEditedAt: nowSeconds(), lastEditedBy: this.user.name, lastEditedById: this.user.userId };
  }

  private checkFields(checked: boolean): Record<string, unknown> {
    // ReminderToggleService.toggleFields: checking stamps who and when and clears
    // out-of-stock; unchecking removes the stamp.
    return checked
      ? {
          isDone: true,
          checkedOffAt: nowSeconds(),
          checkedOffBy: this.user.name,
          checkedOffById: this.user.userId,
          isOutOfStock: false,
        }
      : {
          isDone: false,
          checkedOffAt: FieldValue.delete(),
          checkedOffBy: FieldValue.delete(),
          checkedOffById: FieldValue.delete(),
        };
  }

  async addItems(
    storeRef: string,
    newItems: NewItem[],
  ): Promise<{ store: string; added: Item[]; putBack: Item[]; alreadyOnList: string[] }> {
    const store = await this.findStore(storeRef);
    this.requireEditable(store);

    const existing = await this.db.collection('reminders').where('userStoreId', '==', store.reminderStoreId).get();
    const byTitle = new Map<string, DocumentSnapshot>();
    let maxOrder = -1;
    for (const doc of existing.docs) {
      const d = doc.data();
      if (typeof d.title === 'string') byTitle.set(normalize(d.title), doc);
      maxOrder = Math.max(maxOrder, positionOf(d));
    }

    // Shared-store attribution, as recipeService.addIngredientsToStore does it:
    // the owner's sharedWith is only written once someone accepts, so recover
    // it from reminders already marked shared when it is empty.
    let sharedWith = store.sharedWith;
    if (sharedWith.length === 0) {
      const recovered = new Set<string>();
      for (const doc of existing.docs) {
        const d = doc.data();
        if (d.isShared === true && Array.isArray(d.sharedWith)) d.sharedWith.forEach((n: string) => recovered.add(n));
      }
      recovered.delete(this.user.name);
      sharedWith = [...recovered];
    }
    const isShared = sharedWith.length > 0 || store.sharedBy !== null;

    const batch = this.db.batch();
    const added: Item[] = [];
    const putBack: Item[] = [];
    const alreadyOnList: string[] = [];
    const seen = new Set<string>();
    const toPutBack: { doc: DocumentSnapshot; extra: Record<string, unknown> }[] = [];

    for (const item of newItems) {
      const title = item.title.trim();
      const key = normalize(title);
      if (!key || seen.has(key)) continue;
      seen.add(key);

      const quantity = item.quantity ?? null;
      const category = item.category?.trim() || null;
      const match = byTitle.get(key);
      if (match) {
        const d = match.data()!;
        if (d.isDone === true && d.isOutOfStock !== true) {
          // Bought before and wanted again: uncheck it rather than duplicate it.
          const extra: Record<string, unknown> = {};
          if (item.quantity !== undefined) extra.quantity = quantity;
          if (category) extra.category = category;
          toPutBack.push({ doc: match, extra });
          putBack.push({ ...toItem(match), checked: false, ...(extra as Partial<Item>) });
        } else {
          alreadyOnList.push(d.title);
        }
        continue;
      }

      const ref = this.db.collection('reminders').doc();
      const order = maxOrder + 1 + added.length;
      const data: Record<string, unknown> = {
        title,
        isDone: false,
        userStoreId: store.reminderStoreId,
        storeId: store.catalogId,
        order,
        sortOrder: order,
        category,
        quantity,
        photoURLs: [],
        isShared: false,
        createdAt: nowSeconds(),
      };
      if (isShared) {
        data.isShared = true;
        data.sharedAt = nowSeconds();
        // A recipient shares back to the owner; the owner shares with everyone.
        if (store.sharedBy) data.sharedWith = [store.sharedBy];
        else if (sharedWith.length > 0) data.sharedWith = sharedWith;
        data.sharedFrom = this.user.name;
        data.sharedFromId = this.user.userId;
      }
      batch.set(ref, data);
      added.push({
        itemId: ref.id,
        title,
        checked: false,
        quantity,
        category,
        outOfStock: false,
        addedBy: isShared ? this.user.name : null,
      });
    }

    if (added.length > 0) await batch.commit();
    for (const { doc, extra } of toPutBack) {
      await this.writeToCopies(doc, { ...this.checkFields(false), ...extra, ...this.editStamp() });
    }
    return { store: store.name, added, putBack, alreadyOnList };
  }

  // The items behind these IDs, each checked against the caller's stores.
  private async loadItems(
    itemIds: string[],
    needsEdit: boolean,
  ): Promise<{ doc: DocumentSnapshot; store: Store }[]> {
    const ids = [...new Set(itemIds)];
    if (ids.length === 0) throw new ToolError('No item IDs were given.');
    const stores = await this.stores();
    const byReminderStore = new Map(stores.map(s => [s.reminderStoreId, s]));

    const docs = await this.db.getAll(...ids.map(id => this.db.collection('reminders').doc(id)));
    const unknown: string[] = [];
    const found: { doc: DocumentSnapshot; store: Store }[] = [];
    for (const doc of docs) {
      const store = doc.exists ? byReminderStore.get(doc.data()!.userStoreId) : undefined;
      // An item in someone else's store is reported exactly like a missing one,
      // so IDs can't be used to probe other users' lists.
      if (!store) unknown.push(doc.id);
      else found.push({ doc, store });
    }
    if (unknown.length > 0) {
      throw new ToolError(
        `No item with ID ${unknown.join(', ')} in this user's stores. Call get_items to see current item IDs.`,
      );
    }
    if (needsEdit) found.forEach(({ store }) => this.requireEditable(store));
    return found;
  }

  // Every copy of a reminder: a shared reminder can exist once per participant,
  // tied together by sharedReminderId, and the apps keep them all in step.
  private async copiesOf(doc: DocumentSnapshot): Promise<DocumentSnapshot[]> {
    const sharedReminderId = doc.data()?.sharedReminderId;
    if (typeof sharedReminderId !== 'string' || !sharedReminderId) return [doc];
    const linked = await this.db.collection('reminders').where('sharedReminderId', '==', sharedReminderId).get();
    return linked.empty ? [doc] : linked.docs;
  }

  private async writeToCopies(doc: DocumentSnapshot, fields: Record<string, unknown>): Promise<void> {
    const batch = this.db.batch();
    for (const copy of await this.copiesOf(doc)) batch.update(copy.ref, fields);
    await batch.commit();
  }

  async setChecked(itemIds: string[], checked: boolean): Promise<Item[]> {
    const found = await this.loadItems(itemIds, true);
    const fields = { ...this.checkFields(checked), ...this.editStamp() };
    for (const { doc } of found) await this.writeToCopies(doc, fields);
    return found.map(({ doc }) => ({ ...toItem(doc), checked, outOfStock: checked ? false : toItem(doc).outOfStock }));
  }

  async updateItem(
    itemId: string,
    changes: { title?: string; quantity?: number | null; category?: string | null; outOfStock?: boolean },
  ): Promise<Item> {
    const [{ doc }] = await this.loadItems([itemId], true);
    const fields: Record<string, unknown> = {};
    if (changes.title !== undefined) {
      const title = changes.title.trim();
      if (!title) throw new ToolError('An item title cannot be empty.');
      fields.title = title;
    }
    if (changes.quantity !== undefined) fields.quantity = changes.quantity;
    if (changes.category !== undefined) {
      fields.category = changes.category?.trim() ? changes.category.trim() : FieldValue.delete();
    }
    if (changes.outOfStock !== undefined) {
      fields.isOutOfStock = changes.outOfStock;
      // As toggleOutOfStock: an item that's unavailable is still wanted.
      if (changes.outOfStock) fields.isDone = false;
    }
    if (Object.keys(fields).length === 0) throw new ToolError('Nothing to change: pass at least one field.');

    await this.writeToCopies(doc, { ...fields, ...this.editStamp() });
    const updated = await doc.ref.get();
    return toItem(updated);
  }

  async removeItems(itemIds: string[]): Promise<string[]> {
    const found = await this.loadItems(itemIds, true);
    const removed: string[] = [];
    for (const { doc } of found) {
      const copies = await this.copiesOf(doc);
      const batch = this.db.batch();
      const orphanedPhotos = new Set<string>();
      for (const copy of copies) {
        const d = copy.data() ?? {};
        if (d.isDone === true) {
          // Checked-off items stay visible in the store's history, photos and
          // all (ReminderViewModel.recordHistoryEntry).
          batch.set(this.db.collection('reminder_history').doc(), this.historyEntry(d));
        } else if (Array.isArray(d.photoURLs)) {
          d.photoURLs.forEach((url: unknown) => typeof url === 'string' && orphanedPhotos.add(url));
        }
        batch.delete(copy.ref);
      }
      await batch.commit();
      await this.deletePhotos([...orphanedPhotos]).catch(() => {});
      removed.push(doc.data()?.title ?? doc.id);
    }
    return removed;
  }

  private historyEntry(d: DocumentData): Record<string, unknown> {
    const now = nowSeconds();
    const entry: Record<string, unknown> = {
      userStoreId: d.userStoreId,
      title: d.title ?? '',
      checkedOffAt: typeof d.checkedOffAt === 'number' ? d.checkedOffAt : now,
      deletedAt: now,
      createdBy: typeof d.sharedFrom === 'string' ? d.sharedFrom : this.user.name,
      createdById: typeof d.sharedFromId === 'string' ? d.sharedFromId : this.user.userId,
    };
    if (typeof d.createdAt === 'number') entry.createdAt = d.createdAt;
    if (typeof d.quantity === 'number') entry.quantity = d.quantity;
    if (Array.isArray(d.photoURLs) && d.photoURLs.length > 0) entry.photoURLs = d.photoURLs;
    if (typeof d.category === 'string' && d.category) entry.category = d.category;
    if (typeof d.checkedOffBy === 'string') entry.checkedOffBy = d.checkedOffBy;
    if (typeof d.checkedOffById === 'string') entry.checkedOffById = d.checkedOffById;
    return entry;
  }

  async clearChecked(storeRef: string): Promise<{ store: string; removed: string[] }> {
    const store = await this.findStore(storeRef);
    this.requireEditable(store);
    const snap = await this.db.collection('reminders').where('userStoreId', '==', store.reminderStoreId).get();
    const checked = snap.docs.filter(d => d.data().isDone === true && d.data().isOutOfStock !== true).map(d => d.id);
    if (checked.length === 0) return { store: store.name, removed: [] };
    return { store: store.name, removed: await this.removeItems(checked) };
  }

  // ─── Recipes ──────────────────────────────────────────────────────────────

  async listRecipes(): Promise<Recipe[]> {
    const snap = await this.db.collection('recipes').where('userId', '==', this.user.userId).get();
    return snap.docs
      .filter(d => {
        // The same shape check both apps apply; anything else is skipped.
        const r = d.data();
        return typeof r.name === 'string' && Array.isArray(r.ingredients) && typeof r.createdAt === 'number';
      })
      .sort((a, b) => a.data().createdAt - b.data().createdAt)
      .map(d => ({
        recipeId: d.id,
        name: d.data().name,
        ingredients: d.data().ingredients.filter((i: unknown) => typeof i === 'string'),
      }));
  }

  async createRecipe(name: string, ingredients: string[]): Promise<Recipe> {
    const cleanName = name.trim();
    const cleanIngredients = ingredients.map(i => i.trim()).filter(Boolean);
    if (!cleanName) throw new ToolError('A recipe needs a name.');
    if (cleanIngredients.length === 0) throw new ToolError('A recipe needs at least one ingredient.');
    const ref = await this.db.collection('recipes').add({
      userId: this.user.userId,
      userEmail: this.user.email,
      name: cleanName,
      ingredients: cleanIngredients,
      createdAt: nowSeconds(),
    });
    return { recipeId: ref.id, name: cleanName, ingredients: cleanIngredients };
  }

  async addRecipeToStore(recipeRef: string, storeRef: string) {
    const recipe = pick(await this.listRecipes(), recipeRef, r => r.recipeId, 'recipe');
    const result = await this.addItems(storeRef, recipe.ingredients.map(title => ({ title })));
    return { recipe: recipe.name, ...result };
  }
}
