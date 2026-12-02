---
name: meal-plan-to-list
description: Turn meals, a meal plan, or a recipe into Allim shopping lists, and save recipes for later. Use when the user wants to cook something, plans meals for the week, shares a recipe, or asks to add a saved Allim recipe to a list.
---

# Meal plans and recipes to Allim lists

1. **Start from what exists.** Call `list_recipes`. If the user names a recipe they've saved, use `add_recipe_to_store` and you're done.
2. **Work out the ingredients.** For new meals, list what to buy:
   - Combine duplicates across meals into one item with a total `quantity` (3 onions, not three "Onion" lines).
   - Skip pantry staples most kitchens have (salt, pepper, oil, water) unless the user says they're out. Mention what you skipped in one line so they can add it back.
   - Use shopping names, not recipe phrasing: "Chicken thighs", not "1 lb boneless skinless chicken thighs, diced".
3. **Check what's already listed.** Call `get_items` for the target store so you don't add things that are already there. `add_items` also skips exact duplicates, but you can catch near-duplicates ("Scallions" vs "Green onions").
4. **Pick the store.** Use the user's grocery store as in the add-to-shopping-list skill. Ask if it's unclear. Split specialty ingredients onto a matching store when the user has one.
5. **Add in one call per store**, with categories if the store has `smartCategory` on.
6. **Offer to save.** For a meal they'll likely make again, offer `create_recipe` with the shopping-list ingredient names. Only save once they agree.

Summarize what was added per store, then what was skipped and why, in a few lines.
