// ---------------------------------------------------------------------------
// The tools an AI assistant sees.
//
// Every tool carries a title and readOnlyHint / destructiveHint annotations,
// which the Claude connector directory requires. Results are JSON text, and
// mistakes the assistant can fix (an unknown store, a view-only share, the free
// store limit) come back as tool errors with a message saying what to do.
// ---------------------------------------------------------------------------
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';
import { z } from 'zod';
import { AllimData, MAX_ITEMS_PER_CALL, ToolError } from './data';

export const SERVER_VERSION = '0.1.0';

// The categories the Allim apps sort items into (functions/categoryMemory.js).
export const CATEGORIES = [
  'Produce', 'Dairy', 'Meat & Seafood', 'Bakery', 'Beverages',
  'Snacks', 'Frozen', 'Canned Goods', 'Condiments & Sauces', 'Grains & Pasta',
  'Household', 'Personal Care', 'Baby', 'Pet', 'Health', 'Electronics',
  'Clothing', 'Office & Stationery', 'Furniture', 'Hardware & Tools',
  'Home & Kitchen', 'Toys & Games', 'Sports & Outdoors', 'Automotive',
  'Garden & Outdoor', 'Books & Media', 'Craft & Hobby',
];

const INSTRUCTIONS = `Allim is a location-based shopping reminder app. Each "store" is a list of items to buy at that store, and the user's phone reminds them when they are near it.

- Call list_stores first to learn the user's stores. Tools accept a store's ID or its name.
- Put each item on the store where it would be bought. If no store fits, ask the user, or offer add_store.
- When a store has smartCategory on, give each new item a category from: ${CATEGORIES.join(', ')}.
- Keep item titles short, as a person would write them ("Milk", "AA batteries"); put amounts in quantity.
- Stores shared as view-only can be read but not changed.
- Changes appear in the user's Allim app right away, including for people the store is shared with.`;

const storeParam = z
  .string()
  .min(1)
  .describe('The store, by storeId from list_stores or by name (e.g. "Costco").');

const itemIdsParam = z
  .array(z.string().min(1))
  .min(1)
  .max(MAX_ITEMS_PER_CALL)
  .describe('Item IDs from get_items.');

function ok(value: unknown): CallToolResult {
  return { content: [{ type: 'text', text: JSON.stringify(value, null, 2) }] };
}

// Runs a tool body, turning ToolErrors into a result the assistant can read and
// act on. Anything else is unexpected: logged, and reported without details.
async function run(body: () => Promise<unknown>): Promise<CallToolResult> {
  try {
    return ok(await body());
  } catch (err) {
    if (err instanceof ToolError) {
      return { isError: true, content: [{ type: 'text', text: err.message }] };
    }
    console.error('allim-mcp: tool failed', err);
    return {
      isError: true,
      content: [{ type: 'text', text: 'Allim could not complete this request. Please try again shortly.' }],
    };
  }
}

export function buildServer(data: AllimData): McpServer {
  const server = new McpServer(
    { name: 'allim', title: 'Allim', version: SERVER_VERSION },
    { instructions: INSTRUCTIONS },
  );

  server.registerTool(
    'list_stores',
    {
      title: 'List stores',
      description:
        "List the user's Allim stores (shopping lists), with how many items each still has to get, " +
        'who it is shared with, and whether the user may edit it.',
      inputSchema: {},
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    () => run(async () => ({ stores: await data.listStores() })),
  );

  server.registerTool(
    'get_items',
    {
      title: 'Get store items',
      description: 'Get the items on one store\'s list, in the order the app shows them.',
      inputSchema: {
        store: storeParam,
        include_checked: z
          .boolean()
          .optional()
          .describe('Also return items already checked off. Default false.'),
      },
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    ({ store, include_checked }) => run(() => data.getItems(store, include_checked ?? false)),
  );

  server.registerTool(
    'add_items',
    {
      title: 'Add items',
      description:
        'Add items to a store\'s list. An item already on the list is left alone; one that was checked off ' +
        'is put back on the list instead of duplicated.',
      inputSchema: {
        store: storeParam,
        items: z
          .array(
            z.object({
              title: z.string().min(1).max(200).describe('Short item name, e.g. "Eggs".'),
              quantity: z.number().int().positive().max(9999).optional().describe('How many to get.'),
              category: z.string().max(60).optional().describe('Aisle category, e.g. "Dairy".'),
            }),
          )
          .min(1)
          .max(MAX_ITEMS_PER_CALL),
      },
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    ({ store, items }) => run(() => data.addItems(store, items)),
  );

  server.registerTool(
    'check_off_items',
    {
      title: 'Check off items',
      description:
        'Mark items as bought (checked off), or set checked=false to put them back on the list. ' +
        'Checked items stay in the app until the user clears them.',
      inputSchema: {
        item_ids: itemIdsParam,
        checked: z.boolean().optional().describe('true to check off (default), false to uncheck.'),
      },
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    ({ item_ids, checked }) => run(async () => ({ items: await data.setChecked(item_ids, checked ?? true) })),
  );

  server.registerTool(
    'update_item',
    {
      title: 'Update item',
      description: 'Rename an item, or change its quantity, category, or out-of-stock flag.',
      inputSchema: {
        item_id: z.string().min(1).describe('Item ID from get_items.'),
        title: z.string().min(1).max(200).optional(),
        quantity: z.number().int().positive().max(9999).nullable().optional().describe('null clears it.'),
        category: z.string().max(60).nullable().optional().describe('null clears it.'),
        out_of_stock: z
          .boolean()
          .optional()
          .describe('true when the store was out of it; the item stays on the list.'),
      },
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    ({ item_id, title, quantity, category, out_of_stock }) =>
      run(async () => ({
        item: await data.updateItem(item_id, { title, quantity, category, outOfStock: out_of_stock }),
      })),
  );

  server.registerTool(
    'remove_items',
    {
      title: 'Remove items',
      description:
        'Delete items from a list. For things the user bought, prefer check_off_items. ' +
        'Removed checked-off items remain in the store\'s purchase history in the app.',
      inputSchema: { item_ids: itemIdsParam },
      annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false },
    },
    ({ item_ids }) => run(async () => ({ removed: await data.removeItems(item_ids) })),
  );

  server.registerTool(
    'clear_checked_items',
    {
      title: 'Clear checked items',
      description: "Remove every checked-off item from a store's list. They remain in the store's purchase history.",
      inputSchema: { store: storeParam },
      annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false },
    },
    ({ store }) => run(() => data.clearChecked(store)),
  );

  server.registerTool(
    'add_store',
    {
      title: 'Add store',
      description:
        'Add a store to the user\'s Allim stores, so items can be listed for it. Returns the existing store ' +
        'if the user already has one by that name. Free accounts can have up to 5 stores.',
      inputSchema: {
        name: z.string().min(1).max(80).describe('The store\'s name as the user would say it, e.g. "Trader Joe\'s".'),
      },
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    ({ name }) => run(() => data.addStore(name)),
  );

  server.registerTool(
    'list_recipes',
    {
      title: 'List recipes',
      description: "List the user's saved recipes and their ingredients.",
      inputSchema: {},
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    () => run(async () => ({ recipes: await data.listRecipes() })),
  );

  server.registerTool(
    'create_recipe',
    {
      title: 'Save recipe',
      description: 'Save a recipe (a named ingredient list) to the user\'s Allim recipes.',
      inputSchema: {
        name: z.string().min(1).max(120),
        ingredients: z
          .array(z.string().min(1).max(200))
          .min(1)
          .max(MAX_ITEMS_PER_CALL)
          .describe('Shopping-list style ingredient names, e.g. "Basil", "Parmesan".'),
      },
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
    },
    ({ name, ingredients }) => run(async () => ({ recipe: await data.createRecipe(name, ingredients) })),
  );

  server.registerTool(
    'add_recipe_to_store',
    {
      title: 'Add recipe to store',
      description: "Add a saved recipe's ingredients to a store's list, skipping any already on it.",
      inputSchema: {
        recipe: z.string().min(1).describe('The recipe, by recipeId from list_recipes or by name.'),
        store: storeParam,
      },
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    ({ recipe, store }) => run(() => data.addRecipeToStore(recipe, store)),
  );

  return server;
}
