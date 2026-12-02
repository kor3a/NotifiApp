# Allim for Claude

[Allim](https://nearbuyallim.com) reminds you to buy things when you're near the store that sells them. This plugin connects Claude to your Allim account, so you can manage your lists just by asking:

- "Add eggs, oat milk and dish soap": each item goes on the store where you buy it.
- "Plan three dinners this week and put what I need on my list": ingredients are combined, checked against your list, and added.
- "I got everything at Costco except the paper towels": bought items are checked off, and the missing one is flagged out of stock so you're reminded next time.

Changes appear in the Allim app on iPhone and Android right away, including for people your stores are shared with.

## What's included

- **Allim connector**, a remote MCP server at `https://mcp-tcn5kjzjdq-uc.a.run.app/mcp`. Its tools let Claude list stores, add, check off, edit and remove items, add stores, and save and use recipes.
- **Skills**: `add-to-shopping-list`, `meal-plan-to-list` and `record-shopping-trip`. They teach Claude to put items on the right store, avoid duplicates, and only delete when you ask.

## Setup

You need an Allim account. Create one in the Allim app on the [App Store](https://nearbuyallim.com) or Google Play. When Claude first uses Allim, choose **Connect** and sign in with the same account you use in the app (email or Google), then choose **Allow**. You can disconnect at any time from Claude's connector settings.

Free Allim accounts can have up to 5 stores. Stores shared with you as view-only can be read but not changed.

## Privacy and support

- Privacy policy: https://github.com/kor3a/allim-privacy-policy
- Support: jjamesubongdev@gmail.com

Allim only sees what you ask Claude to do with your lists. Sign-in tokens are stored as one-way hashes and expire on their own.
