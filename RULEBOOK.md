# Outreach Hub rulebook

Every rule the hub follows lives in this file. A change to how the hub behaves starts here: add or edit the row, then the code, then the test. The test page (`test/worker-test.html`) reads this file and **fails** if a row has no matching code or no passing test, so the rulebook and the code cannot drift apart.

Columns: **Code** = names that must exist in the source. **Test** = text that must appear in the name of a passing test (several are separated by `;`).

## Rules the code enforces

| ID | Rule | Code | Test |
|---|---|---|---|
| H01 | Every campaign text and every touch-point text ends with the opt-out line (Reply "quit" to opt out.), even when the text itself says "stop". | `addFooter`, `renderNudge` | the opt-out line stays |
| H02 | STOP, QUIT or a plain request to stop puts the buyer on our own Do Not Text list and the carrier opt-out, cancels their waiting texts and sends the "you are unsubscribed" reply. | `asksToStop`, `OPT_OUT` | plain STOP also puts them on our own do-not-text list |
| H03 | A later YES never lifts Do Not Text. Only you can put someone back on texts, and the hub leaves a note when you do. | `opt-in` | a later YES does not lift our own do-not-text list |
| H04 | A phone reaction (a heart, a thumbs up) is never an opt-out and never an answer. | `isReaction`, `REACTION` | a reaction alert says it was only a reaction |
| H05 | "Wrong number", "not his number", "never heard of him" mark the number Bad number. They never put the buyer on Do Not Text, even with "please remove this number". A buyer already on your Interested list or later is left for you to read. | `isWrongNumber`, `WRONG_NUMBER` | wrong number: marked Bad number, not do-not-text |
| H06 | Strong cursing at us puts the buyer on Do Not Text with no reply. Mild words (damn, hell yes) do not count, a reaction never counts, wrong number wins, and a buyer already on your Interested list or later is left for you to read. | `cursesAtUs`, `PROFANITY` | cursing: they go on do-not-text |
| H07 | A text the carrier cannot deliver (30005 and similar) marks the contact Bad number with the reason. Bad numbers are left out of new campaigns, and alternate numbers are not tried. | `BAD_NUMBER_CODES`, `flagBadNumber` | an undeliverable text (30005) marks the contact Bad number |
| H08 | Texts about a deal go out only inside the deal's own local texting hours. Outside them they wait for the next morning. | `dealWindow`, `closedStates` | texting hours nothing is drafted or sent |
| H09 | A deal with an offer deadline says so: the first text ends with the "More Info" call to action, the follow-up states the deadline and gives the full address. | `deadlineLine`, `fillDeal` | deadline rule: the first text ends with the More Info call to action |
| H10 | The follow-up puts the address, the pictures line and the deal link right after the greeting, and any figures come with the due-diligence line. | `dealTokens`, `DISCLAIMER` | follow-up layout: the address |
| H11 | New deal campaigns start the way the PA deal ran: replies by themselves to a clear yes, the follow-up gives address, link, pictures and the walkthrough invitation, and touch-point follow-ups ask you in Telegram first. All three are changed in Settings. | `DEFAULTS`, `OLD_FOLLOWUP_TEMPLATE` | new deal campaigns start the way the PA deal ran |
| H12 | What a text says about pictures is set per deal (`{{pictures}}`), not hard-coded in the template. | `pictures_note` | the pictures line is saved per deal |
| H13 | DeepSeek only reads an unclear reply on an Auto campaign and sees only the reply text. Words use the basic model, an emoji with no words the stronger one, and punctuation, media or empty replies are never sent. A daily cap applies. | `classifyWithAI` | DeepSeek only ever sees the reply text; DeepSeek: only a reply with no words in it |
| H14 | The Inbox shows every reply plus the last 10 texts you sent. Everything is still saved, and a search looks at everyone. | `idx_messages_contact_dir` | by default only the last 10 texts you sent show |
| H15 | Every failed text is listed with the person's activity score, the carrier's reason, the campaign and the number it came from. | `failedReport` | failed report: every failed person is returned |
| H16 | Touch-point follow-ups for a deal follow your default (Ask me first on Telegram) until you set that deal yourself. Off pauses what is waiting and loses nothing. | `dealMode`, `NUDGE_MODES` | a deal you have not set follows your default |
| H17 | The touch-point texts are spaced by hours after the text before. With an offer deadline the last text becomes a last call the day before it, and nothing goes out after the deadline day. | `planNext` | day before the deadline |
| H18 | A buyer leaves the touch-point schedule the moment they reply, move off the Interested list, opt out or become a bad number. | `nudgeCheck` | a reply ends their schedule |
| H19 | Only Interested buyers who answered one of the deal's campaigns, did not say no, and are waiting on us join the schedule. Being added to the deal is not enough. | `nudgeCandidates` | someone only added to the deal |
| H20 | A touch-point draft that waited is written again from today's facts when you approve it, unless you edited it, and it is refused after the deadline. | `nudgeAction` | approving a draft that waited |
| H21 | Touch-point texts go out at most 3 a minute, and never within 2 hours of a text you sent that buyer yourself. | `runNudges`, `sweepNudges` | a text you sent in the last 2 hours holds the schedule back |
| H22 | An unknown `{{word}}` in the touch-point texts is refused when saving, so a typo can never reach a buyer. | `checkSteps`, `NUDGE_WORDS` | a typo in a {{word}} is refused |
| H23 | Webhooks need the secret key, and Telegram buttons only work from your own chat. | `telegramTap`, `safeEqual` | inbound webhook needs the secret key; a tap from any other chat is ignored |
| H24 | Touch-point follow-up texts are counted on the campaign card as their own "Follow-ups sent" block, once per deal on its newest campaign. They are never added to the campaign's own sent, queued, failed or total numbers, and never reopen a finished campaign. | `nudge_deal_id`, `touch` | counted under Follow-ups |
| H25 | The Inbox has an Acquisitions button: your text to a listing agent, word for word, with the realtor's first name and five blanks (buyer entity, generalized buy box, address, deal structure, buyer credentials). It only fills the text box; sending still needs your Send. It never mentions the double escrow or 0 down from the end buyer, and a blank stays visible in brackets. | `acquisitionsText`, `openAcquisitions` | acquisitions text: reads exactly as written |

## Working agreements (not code, but always followed)

- Nothing is committed, pushed, deployed, restarted or sent to buyers without your OK for that batch. A yes to one batch does not cover the next.
- Passwords, API keys and tokens are never typed, pasted or asked for in chat. You add secrets yourself.
- Deleting anything needs your confirmation first. Downloads need your permission.
- Only programs we started are stopped, by their own task or process id.
- The street address stays out of other systems. The only exception is the hub's follow-up text to a buyer.
- Numbers on the do-not-call list stay in imports (a stop request goes on our own list). Failed numbers are not retried on backup numbers. The buyer data is mobile-only.
- Xleads exports can spend credits, so nothing is exported without Telegram approval and your confirm.
- The agent's offer rules live in `~/browser-agent/docs/HARD_RULES.md` and `docs/HOW_IT_WORKS.md` there; the hub does not repeat them.

## Deploying

- The page (`docs/`) goes live when the commit is pushed (GitHub Pages).
- The Worker goes live by pasting `worker/src/index.js` into the Cloudflare editor and pressing Deploy. Check that a name from the new code is in the editor first, then check the new version shows as Active.

## Adding or changing a rule

1. Write the row here first (plain English, one rule per row).
2. Make the code change. Put the function or setting name in the **Code** column.
3. Add a test whose name contains the **Test** text. Open `test/worker-test.html` through `python3 test/serve.py` and make sure it says ALL PASSED. The rulebook check at the bottom of that page fails if a row's code name is missing from the source or no passing test matches its text.
