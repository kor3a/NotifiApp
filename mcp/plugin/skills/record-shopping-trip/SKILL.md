---
name: record-shopping-trip
description: Update Allim after the user shops. Use when they say they bought, got, or picked up items, that a store was out of something, or ask what's left to get.
---

# Record a shopping trip in Allim

1. **Find the items.** Call `get_items` for the store they were at. If they don't say which store, check the stores with `itemsToGet` > 0 and match the items by name.
2. **Check off what they bought.** Use `check_off_items` with the matching item IDs. Match loosely ("milk" matches "2% milk"). If one word matches several items, ask which they meant.
3. **Flag what the store was out of.** Call `update_item` with `out_of_stock: true`. The item stays on the list, so they're reminded next time.
4. **Say what's left.** In one line, list what's still to get there, and mention another store that has the missed items if they have one.

**Removing is a separate request.** Checked items stay visible in the app until cleared, and that's normal. Only call `clear_checked_items` or `remove_items` when the user asks to clear, delete, or remove items, and say what will go before you do it. Removed checked items still appear in the store's purchase history in the app.
