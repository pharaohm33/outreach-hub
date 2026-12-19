# Outreach Hub

Personal SMS and call hub (SignalWire) for Suede Buffalo LLC (SendMyBuyer). The page is `docs/` (GitHub Pages); the backend is one Cloudflare Worker, `worker/src/index.js`, with D1.

## Read first

- `RULEBOOK.md` is the one list of rules everything runs through. A behavior change starts there: write or edit the row, then the code, then a test whose name contains the row's Test text. The test page fails if a row has no code or no passing test.
- `README.md` explains the features.

## Run the tests

```
python3 test/serve.py
```

Then open http://127.0.0.1:8791/test/worker-test.html. The title must say ALL PASSED. The demo app is at http://127.0.0.1:8791/test/app.html (in-memory backend). Stop only the server you started.

## Working agreements

- Never commit, push, deploy or restart without the user's OK for that batch. A yes to one batch does not cover the next.
- Never type or ask for passwords, API keys or tokens. The user adds secrets themselves.
- Never send texts to buyers without the user confirming.
- A campaign stays off until the user approves the exact text: the hub starts texting the moment a campaign is created, so show the text, offer to improve it, and create it only after the yes.
- The start-to-finish buyer outreach steps (Xleads pull, review sheet, text draft, send) are in `~/browser-agent/docs/SOP_BUYER_OUTREACH.md`. A hook in `~/.claude` (installer: `~/browser-agent/claude_setup/`) puts these rules in front of every chat.
- Deploying the Worker: paste `worker/src/index.js` into the Cloudflare editor and press Deploy (see the Deploying section of RULEBOOK.md). The page goes live on push.
- Daily deal check (rulebook H39): the hub asks the browser agent to check a deal before its texts go out each day; a gone deal is paused and never resumed unless the user looked and says it is still available; if the Mac is off the texts go on with caution and Telegram says so.
- Never the same buyer twice for one deal (rulebook H41): a new campaign for a deal leaves out every buyer already texted about it; `allow_retext` is only for a re-text the user asked for, never set by the agent or the page.
- Comp records (rulebook H42): the comps behind a deal's ARV (date sold, price per sqft or acre, distance, engine) are kept for record keeping, admin only (behind the hub password), never on a public page or in a text. Your correction sits beside the original numbers, never over them. The same record lives on the agent's Mac and in the SendMyBuyer admin sheet (site rule LEAK-6).
- Xleads search ladder (rulebook H43): a deal's buyers are searched in the deal's own city first, then its 3 nearest cities, the whole state only as the last resort; a buyer matches on AVM and/or price paid within 50% of the asking price, same asset class. A deal that still falls short is reported per deal, never loosened quietly. The browser agent enforces it (its runbook rule 12).
- No duplicate phone numbers (rulebook H44): one phone number is one buyer, at every step from the Xleads export to the hub import; a list is shown for approval only when its repeated numbers count is 0. Xleads exports are at most about 1,500 rows each.
- Every buyer list keeps the settings that made it (rulebook H45): the browser agent saves a list's search places, value basis and range, lead types, drive radius and export options with the list, so the list keeps the settings that worked and you can compare them later.
