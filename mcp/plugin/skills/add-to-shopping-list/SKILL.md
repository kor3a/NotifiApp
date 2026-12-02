---
name: add-to-shopping-list
description: Put things the user needs to buy on the right Allim store list. Use when the user says they need, are out of, or want to pick up something ("add milk", "we're out of dish soap", "remind me to get batteries"), or dictates a mixed list of items.
---

# Add items to the right Allim store

Allim reminds the user to buy things when their phone is near the store, so an item only helps if it's on the store where they'll actually buy it.

1. **Learn the stores.** Call `list_stores` once per conversation. Note each store's `permission` (`view` stores can't be changed) and `smartCategory`.
2. **Route each item.** Put it on the store that sells it, based on the store's name and kind:
   - Groceries and food go to the grocery store the user uses most. If several fit, prefer the one that already has the most `itemsToGet`.
   - Medicine and toiletries go to a pharmacy. Tools and paint go to a hardware store. Clothes go to a clothing store.
   - A specialty item goes to the store that clearly matches, such as Korean groceries to H Mart.
   - When no store fits, or two fit equally and it matters, **ask** rather than guess. Offer `add_store` if they name a new one.
3. **Write items the way a person would.** Use short titles ("Eggs", "AA batteries") and put amounts in `quantity` (a whole number of units). Keep a useful detail in the title ("Oat milk", "2% milk") and leave out filler like "some" or "a pack of".
4. **Categorize when asked to.** If the store has `smartCategory: true`, give each item a `category` from the list in the server instructions.
5. **Batch by store.** Make one `add_items` call per store with all of its items.
6. **Report briefly.** Say what went where, grouped by store, in one or two lines. Mention any items that were already on the list (`alreadyOnList`) or put back after being checked off (`putBack`). Don't repeat item IDs.

Don't remove or check off anything while adding: a request to add is never permission to delete.
