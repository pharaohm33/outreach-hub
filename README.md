# Outreach Hub

A small GoHighLevel-style outreach tool on **your own SignalWire account**:

- **Contacts**: CSV import (including skip-trace files with Phone 1/2/3 columns: finds them automatically, can leave out numbers marked do-not-call, puts mobile numbers first, keeps the other numbers on the contact), tags, statuses, opt-out and do-not-call flags
- **Inbox**: two-way SMS conversations
- **SMS campaigns**: merge fields (`{{first_name}}`), **drip sending (1 text every X seconds, default 60)** or fast batches, background sending, pause/resume/cancel, reply counts, automatic STOP handling
- **Follow-up texts**: add up to 5 follow-ups to a campaign, each sent after a delay you choose (minutes, hours or days) counted from the previous text. Anyone who replies or texts STOP drops out automatically
- **Approval tracker**: the dashboard and a banner show whether your SignalWire Brand, Campaign and number are approved for texting, checked every time you open the app
- **Power dialer**: dials one lead at a time, detects answering machines, and either connects a person to you or plays your recorded **voicemail drop** and moves on. Auto-dial next lead, call script, dispositions, manual "Drop voicemail" button
- **Recordings and voicemail**: record in the browser or upload a file for dialer drops and your incoming-call greeting; callers you miss leave messages in a **Voicemail** inbox (your personal voicemail stays empty)
- Optional contact-hours window (off until you turn it on), max attempts, do-not-call list

## How it fits together

```
GitHub Pages (docs/)  ──────►  Cloudflare Worker (worker/)  ──────►  SignalWire
 the UI, static files          holds your SignalWire secrets,         SMS + Voice
 no secrets in it              D1 database, webhooks, SMS queue
```

GitHub Pages can only serve static files, and SignalWire credentials must never sit in browser code, so a tiny backend is required. A Cloudflare Worker is free at this scale and is one file with no dependencies (`worker/src/index.js`).

### How the dialer reaches you
You talk on **your own cell phone**. When you press **Start session**, SignalWire calls your phone; answer it and stay on the line. That call sits in a conference. The dialer then places each lead's call with answering-machine detection:

- a **person** answers: they are dropped into your conference and you are talking
- a **machine** answers: your voicemail plays after the beep and the call ends, and you never hear it

The web page is the control panel (queue, script, notes, outcomes). Mute and volume are on your phone.

## Set it up (about 20 minutes)

### 1. SignalWire
1. Create a project at signalwire.com. Note your **Space name** (the part before `.signalwire.com` in your dashboard URL) and the **Project ID**.
2. In the project's **API** tab, create a token with the **Voice**, **Messaging** and **Numbers** scopes. Copy it.
3. Buy a phone number with SMS and Voice. Use one that nothing else points to, because connecting it replaces its webhooks.
4. US texting: register your brand and campaign (10DLC) in the SignalWire dashboard. Carriers block unregistered marketing texts.
5. Trial accounts are restricted (typically only verified numbers can be reached). Upgrade before contacting real people.

### 2. Cloudflare Worker

**No command line (dashboard):**
1. Cloudflare dashboard, **Workers & Pages**, **Create**, **Hello World**, name it `outreach-hub`, Deploy, then **Edit code**. Replace everything with the contents of `worker/src/index.js`. Deploy.
2. **Storage & databases**, **D1**, create a database named `outreach-hub`.
3. Worker, **Settings**, **Bindings**, **Add**, **D1 database**: variable name `DB`, pick that database.
4. Worker, **Settings**, **Variables and Secrets**: add secrets `APP_PASSWORD` (choose a long one), `SIGNALWIRE_SPACE`, `SIGNALWIRE_PROJECT_ID`, `SIGNALWIRE_API_TOKEN`, and a plain variable `ALLOWED_ORIGIN` = `https://YOURNAME.github.io`.
5. Worker, **Settings**, **Triggers**, **Cron Triggers**: add `* * * * *` (this sends campaign texts in the background).

**Or with Wrangler:**
```bash
cd worker
npx wrangler d1 create outreach-hub          # paste the database_id into wrangler.toml
# edit ALLOWED_ORIGIN in wrangler.toml
npx wrangler secret put APP_PASSWORD
npx wrangler secret put SIGNALWIRE_SPACE
npx wrangler secret put SIGNALWIRE_PROJECT_ID
npx wrangler secret put SIGNALWIRE_API_TOKEN
npx wrangler deploy
```
Tables are created automatically on first use. Note your Worker URL (`https://outreach-hub.<you>.workers.dev`).

### 3. GitHub Pages
Push this repo to GitHub, then **Settings, Pages, Deploy from a branch, `main`, folder `/docs`**. Your UI is at `https://YOURNAME.github.io/REPO/`.

### 4. Connect
Open the page, enter the Worker URL and your `APP_PASSWORD`. Go to **Settings**, type **your cell phone number**, **Load my SignalWire numbers**, pick the number, **Connect this number**. That points the number's text and call webhooks at your Worker (each URL carries a private key only your Worker and SignalWire know).

Then import contacts, record a voicemail, and open the Dialer.

## Put it on your iPhone (home-screen app)

The same site works as an app, so your phone and your computer always show the same data (both talk to your Worker).

1. On the iPhone, open your Pages address in **Safari** (it must be Safari for the first install).
2. Tap the **Share** button, then **Add to Home Screen**, then **Add**.
3. Open **Outreach** from the home screen. It opens full screen with its own icon.
4. Sign in once inside the app (Worker URL and password). The installed app keeps its own sign-in, separate from Safari's.

On a phone the menu moves to a bar along the bottom (Inbox, Contacts, Campaigns, Dialer, More), conversations open full screen, and contacts show as cards.
To update the app, just close it and open it again. It always loads the newest version when it has a connection.

## Incoming calls and voicemail

When someone calls your SignalWire number:

1. Your cell phone rings (the number you saved in Settings). The call shows your hub number as the caller; when you answer, a voice says who is calling and you press **1** to take it.
2. If you do not answer, hang up, or your phone company's voicemail would have picked up, the caller hears your greeting and leaves a message **here**. Nothing lands on your personal voicemail.
3. Open **Voicemail** in the app to listen, call back, text, or delete. New messages show a number on the Voicemail tab.

Set your own greeting on the **Recordings** page: record or upload it, then press **Use as my greeting** (or leave it on the computer voice). Change how long your phone rings, or turn the press-1 step off, under **Voicemail > Call settings**. Leave press-1 on: without it your phone company's voicemail "answers" and the caller never reaches the hub.

After updating this app, deploy the new `worker/src/index.js` to your Worker (it creates the new table by itself). You do not need to reconnect your number.

## Telegram alerts (optional)

Get a Telegram message when someone texts you, leaves a voicemail, or calls and hangs up without a message.

1. In Telegram, message **@BotFather**, send `/newbot`, and copy the token (an existing bot works too).
2. Open a chat with your bot and send it "hi".
3. Message **@userinfobot** to get your chat **Id**.
4. In Cloudflare, on your Worker, add two secrets: `TELEGRAM_BOT_TOKEN` and `TELEGRAM_CHAT_ID`. Deploy.
5. In the app, **Settings > Telegram alerts > Send test alert**. Pressing it also lets alerts link straight back into the app.

The three switches in that card choose which alerts you get. A Telegram problem never stops texting or calling.

## Lists and deals

Every contact can sit on one **list**: Do Not Call, Non-Responsive Buyer, Buyer Interested, Negotiation, Offer Accepted (Verbally), Under Contract or Closed. "Not interested" deliberately has no list. Pick a list from the drop-down at the top of a text conversation, from **Contacts** (select people, then **Move to list**), or by tapping a button under a Telegram alert. **Do Not Call** also blocks texts and calls to that number, and taking someone off it lifts the blocks unless they replied STOP themselves. People on any list are skipped by the dialer queue.

A **deal** is a named group of buyers for one property (**More > Deals**). Add buyers by searching, or add everyone on a list at once. A buyer can be on several deals, and each deal shows where every buyer stands. Telegram alerts also have an **Add to a deal** button.

**Deals sync with sendmybuyer.com.** The browser agent reads the site's deals and posts each deal's id, code, city, state, county, status, type, price, the street address (once the site has the real one, never its "not disclosed" placeholder) and the deal's public page link to `POST /api/deals/sync` (never the source link, private notes or contact details). A street address you typed yourself is kept until the site sends a real one. A new Active listing becomes a deal named like `AZ-3 · Tucson, AZ` (tagged SendMyBuyer); a deal that goes Dead or Sold on the site is closed here, and reopened if it goes Active again. A deal you closed or renamed yourself is left alone until the site changes it, and nothing is ever deleted. The Deals screen shows when it last synced. To keep it from running all day, the default is to sync only when you want: press **Sync now** on the Deals screen, or tick **Sync with SendMyBuyer when I open the hub** (once per page load, at most once a minute). Both use a small helper on your Mac (`./run.sh hub helper-install` in the browser-agent folder), so they do nothing on your phone or when the Mac is off; the first time, Chrome may ask to allow access to your local network, say yes.

**Best deals first.** The sync also carries a short buyer-profit summary the site keeps for each deal (admin-only there, copied word for word from the listing: for example "Tight for flippers", flip profit as a percent of ARV, rental cap rate, exit risk, and how long the deal has been listed on the source page; never the full math, address or source link). The Deals screen shows it under each deal, and **Order open deals by** puts the best flip or the best rental first, so you can pick which deals to push to buyers. Deals the site has no summary for (land) go last. The hub is behind your own password, so only you see it.

**Importing a buyer list.** In **Contacts > Import**, a skip-traced cash-buyer file with `Contact1Name`, `Contact1Phone_1`, `Contact1Phone_1_DNC`... columns is understood as it is: each contact gets its own phone numbers and its own do-not-call and litigator flags, numbers flagged do-not-call or litigator are left out (both boxes can be turned off), companies and LLCs (also when typed in the name column) go in **Company**, ALL CAPS names are tidied, and the property each buyer last bought (address, city, state, county, price, type, date) is kept on the contact. A line under the column pickers says exactly how many contacts will be imported before you press Import. Pick a deal in the same dialog and everyone imported becomes that deal's buyer list.

**Matching buyers to a deal.** On a deal, **Find likely buyers** ranks the buyers on file by where they last bought (county scores most, then city; the state must match), the kind of property, the price they paid against the asking price, how recently they bought and whether they showed interest before, and says why. Tick the ones to add to the deal. People marked do-not-call or opted out never appear. **Property details** on the deal lets you type the street address (until SendMyBuyer sends it) and fix the price, county or link.

**Texting a deal's buyers.** On **SMS Campaigns**, pick the deal and press **Use my deal message**: a greeting, who is sending ("{{sender_name}} with {{company_name}}", Suede Buffalo by default) and a question asking if they want more details, ending with the opt-out line ("Reply QUIT to opt out.", since people text STOP either way and both work). The preview shows the first 3 texts exactly as they will be queued (it is the same code that queues them), plus a warning when the deal has no street address, link or price yet. **Tracking per deal.** A deal text only goes to buyers assigned to that deal (a message with deal words will not send without one). Each deal shows where every buyer stands: not texted yet, texted, replied, needs your OK, details sent, said no. Click a count to filter. *Skip buyers who already got a text about this deal* (on by default in Campaigns) keeps anyone from getting the same deal twice. Any text that shows the deal's figures always carries the line "All numbers are estimates. Please verify everything with your own due diligence; you are responsible for your own analysis."

**Interested list.** A buyer who answers a deal text asking for more info (a clear yes, or one DeepSeek reads as a yes in automatic mode), or whose follow-up you approve, moves to the Interested list by itself, whatever the reply setting. Anyone further along (Negotiation, Offer Accepted, Under Contract, Closed) is never moved back, and a no or an unclear answer moves no one.

**Inbox read state.** "Mark all read" (next to the search box) clears every unread conversation at once. "Mark unread" in an open conversation puts it back as unread (it closes the conversation so opening it does not mark it read again). The Inbox count in the menu follows both.

**Activity score.** If the file has an activity score for each number (for example `Contact1Phone_1_ActivityScore`), the import reads it, saves it on the contact (shown as a "score 65" chip) and can leave out numbers below a minimum you type in the Import dialog (0 keeps everything; a number with no score is kept). The dashboard card "Activity score vs delivery" then groups every person's first text by score band (0-29, 30-49, 50-69, 70-89, 90-100, no score) and shows how many were delivered, not delivered (bounced), had no delivery report yet, replied, or said stop, so you can see which scores are worth texting.

**Mobile-only import.** In the Import CSV dialog, "Only import numbers the file types as mobile / wireless / cell" is on by default. A number whose own type column (for example `Contact1Phone_1_Type`) says Landline, VoIP or anything other than mobile, wireless or cell is left out and counted ("N left out (not mobile)"). A number with no type to read is kept, so this only works as well as the file's type column. Turn the box off to import everything.

**Bad numbers.** When a text comes back undeliverable with error 30005 (the carrier does not know the number: disconnected, or a VoIP/app number that cannot get texts), 30006 (landline or unreachable carrier), 21211 (not a valid number) or 21614 (not a mobile number), the contact is marked "Bad number", their waiting texts are dropped, they are left out of new campaigns and buyer matches, and the reason is added to their notes. Someone who has already written back is never flagged. A temporary failure (such as 30003, phone off) does not flag. Backup numbers are not tried automatically.

**Sender numbers for a deal.** When you pick a deal, "Send from" automatically selects "Numbers in NC" (or the deal's state): every number you own whose area code belongs to that state, spread evenly (the number that has sent the fewest lately goes first, and follow-ups stay on the number that sent the first text). If none of your numbers match, the form says so. "Use all" (or "All my numbers") spreads over every number you have instead, and picking a number yourself is never overridden.

**Deal texting hours.** Texts about a deal only go out between 7:00am and 8:30pm in the deal's own local time (taken from its state: Eastern for North Carolina, Central for Texas, and so on; a state split across two zones uses the larger part). A text that would go out after 8:30pm stays queued and starts at 7:00am the next morning, so nothing is lost or dropped; follow-up texts of the same campaign follow the same rule, while replies you approve and texts that are not about a deal are never held. Change the times, or turn the rule off, under Settings, "Deal texting hours" (`deal_hours`, `deal_window_start`, `deal_window_end` in minutes after midnight). A deal with no state cannot be placed, so the form tells you to add one. The campaign form says when it will send ("All 57 texts can go out today", "About 210 can go out today, the other 190 go out tomorrow starting 7:00am"). In the campaign Deal picker, only deals with buyers assigned can be picked; the others are listed greyed out underneath.

**Sorting deals.** The Deals page and the campaign "Deal" picker share one sort choice (kept in this browser): **Best first** (the default) puts the biggest flip profit % of ARV first in tiers (30%+, 20-30%, 10-20%, under 10%, none) and the newest deal first inside each tier, so profit matters most and newness breaks ties; **Highest profit** (exact % order, newest on ties); **Newest first** (how long the marketplace has had it listed, else how long since it came into the hub); **Best rental return**; or **Order added**. Each deal in the picker shows its flip % and age next to the name. Both places also have **State**, **City** and **Property type** boxes that only list places your deals are in, with how many each has (picking a state narrows the cities); they are not remembered, so you never forget why a deal is hidden, and a deal you already picked in a campaign stays in its list. The code is `docs/js/dealsort.js`.

**Usage and cost.** The Dashboard has a "Usage and cost" card, and sending `/usage` to your Telegram bot gives the same report (only your own chat is answered). It shows texts sent in the last 24 hours, 7 days and 30 days with the cost and the average cost per text (SignalWire's own price for each text, an estimate for one it has not priced yet, failed and received texts left out), the same average for each of your numbers, and the available funds on SignalWire and DeepSeek. DeepSeek is only shown as spent for replies it actually read (tokens it reported, priced with `deepseek_in_per_m` / `deepseek_out_per_m`, $0.28 / $0.42 per million by default; change them under settings if prices change), and says "Not used yet" until then. SignalWire only reports the balance to a Personal Access Token (not the project token the texts use): create one in your SignalWire dashboard (you must be an owner or admin of the space) and add it as the Worker secret `SIGNALWIRE_PAT`; until then the card says what to add. DeepSeek's balance shows as soon as `DEEPSEEK_API_KEY` is set. After the first deploy of this, press the Telegram test alert once (or call `POST /telegram/connect`) so Telegram starts sending `/usage` to the Worker.

**Review in Telegram.** When a reply is unclear (or the reply setting is manual), Telegram sends two messages: what they said and a question "Is the next message what you want to send them?", then the follow-up on its own, exactly as the buyer would get it (same line breaks, nothing added), with buttons under it: Yes, send this / Skip, and for unclear replies also Interested / Not interested. The first message links to the hub inbox if you would rather answer in your own words. Nothing is sent until you tap Yes.

**Zip code rule.** Every deal text names the deal's zip code after the city and state ("Philadelphia, PA 19141"), taken from the end of the deal's address, even in a template that only has `{{city}}, {{state}}` (the new `{{zip}}` word does the same by hand). A deal with no zip leaves it out and the Campaigns screen warns you. The street itself is never put in a text.

**Offer deadline rule.** When a deal has an offer deadline (the "Offer Deadline" row of its SendMyBuyer page; the browser agent's deal sync fills it in, or type it on the deal as yyyy-mm-dd), every deal text says so. The first text ends with the call to action `Offers are due December 18 (8 days left). Reply "More Info" for more details.` in place of "Want more details?", right before the opt-out line. The follow-up gets `Offers are due December 18 (8 days left).` before its closing line. It is added to any template, never doubled, left out once the deadline has passed, and can be switched off with the `deadline_cta` setting. A "More Info" reply already counts as a yes.

**Follow-up gives the full address.** The follow-up text (the second text a buyer gets after asking for details) always includes the deal's full street address, like `Address: 6233 N Bouvier St, Philadelphia, PA 19141`, as long as the deal has a real address from the source (the deal sync fills it in once the site has it, or you type it on the deal). It goes in the `{{extras}}` spot, or before "Full details:" if your template has no `{{extras}}`/`{{address}}`. The first text still only says an address exists. No address on the deal: it says nothing about one.

**Reactions are never opt-outs.** An iPhone or Android reaction to one of our texts ("Reacted ❤️ to “Hi Frederick…”", "Loved “…”", "Liked", "Disliked", "Laughed at", "Emphasized", "Questioned", "Removed a heart from…") quotes our own text, including the "Reply QUIT to opt out" line, so it is read as a reaction: it does not opt anyone out, does not count as an answer, and you get a Telegram note that they reacted. A bare emoji is not an opt-out either. Real stops (STOP, QUIT, "don't text me", "remove me"...) still opt out. If someone is wrongly opted out, open them in the Inbox and press **Put back on texts** (clears the do-not-text flags and leaves a note).

**Login.** The Worker URL is remembered, even after signing out. On the login page it shows greyed in the URL box and **Tab** fills it in; then type your password.

**Pictures and videos.** A picture or video a buyer texts us is saved (it used to show only as "[media message]"), shown in the Inbox thread (tap to open it full size), and linked in the Telegram alert. Older "[media message]" texts are fetched from SignalWire the next time you open that thread.

**Buy box.** When a buyer's short reply asks for a kind of property ("multifamily please", "land under 50k"), the hub writes it in their **Buy box** (shown and editable on the contact), adds a `wants-multifamily`-style tag, notes the date, what they said and what they own (address, type, value (AVM) and what they paid, when the import has them), moves them to **Responsive Buyer**, and sends you a Telegram note. Buyers with a buy box are only matched to deals of the kind they asked for. "No" or "No thanks" is about one deal, never an opt-out.

**Responsive Buyer** is a list between Non-Responsive and Buyer Interested: they answered, but not about the deal you sent.

**Snippets.** In the Inbox press **Snippets** next to Send: saved messages (add, edit, delete your own). Pick one and it is filled in for that buyer (their name; for a deal, the deal's words, zip, full address and deadline) and put in the text box, never sent by itself. **Enter** now makes a new line; a text only goes out when you press **Send**.

**Inbox search** looks inside the messages as well as names and numbers.

**Deal tag.** In the Inbox each buyer shows a small tag for the deal they were texted about, like `PA-3 (Condo) Townhouse Asking $95k` (the deal's code, property type and asking price). Once a deal is dead (closed or off the market) the tag shrinks to the code, `(Dead)` and the day it died, like `PA-3 (Dead) Dec 10`. The hub remembers the day a deal goes dead from now on; deals that died before this update show `(Dead)` without a date.

**Inbox filters and read/unread.** Above the conversation list you can show only **Unread** (or only Read), only one **tag**, only one **deal** (buyers texted about it or on it) and only one **list**, together with the search box. Each row has a small round button to mark it read (check mark) or unread (dot) without opening it; the thread header still has Mark unread and the list still has Mark all read. The tag and deal pickers only list what is in your conversations.

**Which conversations the Inbox shows.** The Inbox is for responses. The first picker has three views. **Replies + last 10 sent** (the default) shows everyone who replied, is unread or sits on a list (Interested, Do Not Text and so on), plus the 10 texts you sent most recently, so you can watch texts going out and know the sending is working; the rest of what a campaign sent stays out of view. It is newest first, 300 at a time with a **Show more** button, so a busy sending day never hides an older reply. **Replied, unread or on a list** drops the last-10 sends. **Everything texted** shows every thread. A search always looks at everyone. Every message is always saved; the views only change what is listed.

**Wrong number replies.** If someone texts back that it is not the buyer's number ("wrong number", "wrong person", "not his number", "never heard of him", "that number was reassigned"), the hub marks the contact **Bad number**, writes the reason in their notes, drops any texts still waiting for that number, and does **not** put the buyer on Do Not Text or send the "you are unsubscribed" reply. This holds even if they add "please remove this number". A plain STOP / QUIT or a request to stop texting still goes on Do Not Text. A buyer already on your Interested (or later) list who says "wrong number" is left alone for you to read. The Telegram alert says what was done. A bare STOP from someone whose number is wrong cannot be told apart from a real opt-out, so it stays on Do Not Text.

**Follow-up schedule for interested buyers (Deals page).** Buyers on the Interested list who got the deal details and then went quiet can be followed up automatically. The same **Touch-point follow-ups** card shows on the Deals page and under each deal campaign on the SMS Campaigns page (the New campaign form has a mode picker too). Every deal follows your default until you set it on that deal; the default is **Ask me first** (each text arrives as a draft in Telegram and on the card, with Send / Skip / Stop) and is changed in Settings, New deal defaults, where **Send automatically** and **Off** are also offered. On the SMS Campaigns page each deal's newest campaign also has a separate **Follow-ups sent** block (sent, delivered, waiting, failed, buyers on the schedule, drafts that need your OK); those texts are never added to the campaign's own numbers. **Replies to a follow-up.** When an Interested buyer answers a follow-up text, the hub reads the reply and sends you a proposal on Telegram, also shown as "Waiting for your decision" on the card. A plain whole-message "No" ("no", "no thank you", "not interested", "found another") is acted on by itself: the buyer is marked Not interested in that deal, never do-not-text, and you get a Telegram message with **Undo** and **Also do-not-text**; Settings can turn this off ("Everything asks me"). It tells apart a clear no, a pause with a date ("back next week"), a request for pictures, a price objection, a yes, a question, a no that also says what they want, and unclear. For everything else nothing is done until you tap: **Not interested** closes them for this deal and marks them Not interested, **Pause until [date]** holds their schedule to the date, **Send this reply** queues a drafted reply (for someone asking for pictures it says there are none yet, the deal's rehab level and estimated repair range from Property details, and asks for walkthrough times), **Keep chasing** puts them back, **I'll answer it** leaves it with you. Only a whole-message "No" is called a clear no. A reply of only question marks to the first deal text means not interested. A buyer stopped because they replied has a **Put back on schedule** button for when they already have what they need (for example, they asked for info at the same moment they got the details): their earlier reply no longer stops it, and a new reply does. An automatic deal follow-up (a clear yes on an Auto campaign) now waits 30 seconds before it goes out, so someone who types two messages in a row gets one answer. Both cards open with a big banner (green ON, amber OFF) and a **Turn ON / Turn OFF** button, so you can switch the schedule for a deal without opening anything else. Turning a deal Off pauses what is waiting and turning it back on wakes it up. Starting the schedule for Interested buyers who answered one of this deal's campaigns (not just anyone added to the deal), did not say no, and are waiting on us (our text was the last one). After that, every 10 minutes the hub looks again, so a buyer you answered by hand joins too. There are four texts, each due after the one before it went out (4 hours, then 24, 48 and 72): do you want to make an offer, would you like a walkthrough, and, when the deal has an offer deadline, "The last day to send in a written offer is December 18." With a deadline, the last text becomes a last call the day before it and nothing goes out after the deadline day. A buyer leaves the schedule the moment they reply (it is yours to answer), move off the Interested list, opt out or become a bad number. A draft that waited is written again from today's facts when you approve it (so "tomorrow" is never stale) unless you edited it, and it is refused once the deadline day has passed. Texts go out one batch of at most 3 a minute, only inside the deal's texting hours, and not within 2 hours of a text you sent them yourself. The words are editable (Edit the texts; one set for every deal) with {{first_name}} {{type}} {{city}} {{state}} {{link}} {{pictures}} {{deadline_sentence}}, and the opt-out line is always added. A word in braces the hub does not know (a typo such as {{firstname}}) is refused when you save.

**Cursing.** If a buyer replies with strong profanity (the f-word, "bitch", "asshole", "bullshit" and similar), the hub puts them on Do Not Text, cancels their waiting texts and sends no reply. Only clearly hostile words count: mild ones like "damn" or "hell yes" do not, a phone reaction never does, and "wrong number" still wins (Bad number). A buyer already on your Interested (or later) list who swears is left alone for you to read. The Telegram alert (🤬) says what was done, and you can move them off Do Not Text in the app.

**Failed texts (Dashboard).** Under the activity-score table, a **Failed texts** card lists every person whose text did not go through: when, name, number, **activity score**, why (the carrier's own error code, told apart as a dead or non-mobile number or a temporary problem), campaign, the number it was sent from, and whether they **replied** or **opted out**. It also shows the average activity score of failed people next to those who got their text, and how each of your sending numbers is doing (texted, failed, failure rate). It counts people, so someone who failed twice shows once with the number of texts; the campaign card counts texts, which is why its failed number can be higher than the number of people flagged Bad number. The card has a **Minimize** button (the hub remembers your choice on this browser) so it does not take over the page, and the list shows 25 people per page with Previous / Next. The list is not cut off: it holds every failed person, and a menu narrows it to one campaign. A **By campaign** table shows, for each campaign, how many people were texted and how many failed (dead number or temporary, replied, opted out, average score), and **Download all as CSV** saves every column for every failed person. Groups under 50 texts are only a rough guide.

**DeepSeek stays cheap.** The hub uses DeepSeek for one thing only: reading an unclear reply to a deal text (campaigns whose replies are set to Auto). A reply with words is read by the basic model with thinking off; the stronger model (`deepseek_pro_model`, default deepseek-v4-pro) is used only when a reply has no words in it, such as a thumbs-up emoji. A picture, voice note or video is never sent (DeepSeek cannot read it), so it waits for you. A daily cap (`deepseek_daily_cap`, default 100 reads in 24 hours) stops runaway use: past it, replies are left for you. Nothing else in the hub calls DeepSeek.

**Richer Telegram alerts.** Every reply now comes as one alert that shows what they texted (and which number they texted, if not your main one), the deal they were texted about (like `PA-3 (Condo) Townhouse Asking $95k`) and a **What was done** list of everything the hub did on its own: marked do-not-text, put back on texts, counted as a reaction, cancelled waiting follow-ups, saved a buy box (with the value of what they own) and moved to Responsive Buyer, moved to Buyer Interested, drafted a follow-up and is waiting for your OK, or is sending the follow-up. It says `Nothing automatic` when nothing happened. A **Open in Outreach Hub** button at the top opens that conversation (it needs the app address saved in Settings), and the list buttons under it let you fix a wrong move. A drafted follow-up comes as its own message right under the alert, with Yes and Skip.

**Follow-up layout.** A follow-up now starts with the greeting, then the deal's street address, the line about photos and the deal link together, and only then the numbers: `Thanks Damir! Here is the Townhouse in Philadelphia, PA 19141.` / `Address: 6233 N Bouvier St, Philadelphia, PA 19141` / `We have photos ready for you.` / `Full details: <link>` / the figures / `Let us know if you are interested.` A follow-up written without an address line gets the address put right under its greeting. `{{full_address}}` gives the street, city and state once. A deal that has few pictures can say so in its own follow-up (the PA-3 campaign does).

**Deal local time.** Next to the deal tag in the Inbox, on each campaign card and in **Settings in use**, the hub shows the time where the deal is and the time on your own clock, for example `9:19pm Eastern there (6:19pm for you)`, and whether that is inside or outside the texting hours (and when they open), so you never have to work out the time zone. It uses the deal's state; a deal with no state shows nothing.

**Keeping Cloudflare usage low.** The hub reads as little as it can: busy lookups have indexes, the every-minute job does nothing (three tiny reads) when no campaign can send right now (nothing running, or the deal is outside its texting hours), the table check runs only when the code changed it, the campaign list counts each campaign's texts in one pass, and the screens ask a tiny `/pulse` question ("anything new?") and reload their lists only when something changed (the Inbox every 10 seconds, the unread badge and idle campaign list once a minute, a running campaign every 10 seconds, and nothing while the tab is hidden). Cleanup of texts that can never go out runs every 10 minutes instead of every minute; the sending step itself already skips them.

**Settings in use.** On a running or paused campaign press **Settings in use** to see what it is using right now (first text, follow-up, drip, sender numbers, sending hours) and change it while it runs: a new first text updates the texts still waiting, the follow-up applies to the next reply, the drip re-spaces the waiting texts, and the sending hours apply to every deal campaign.

**How the texts read.** Both deal texts are short paragraphs with blank lines between them, the figures one per line ("Asking: $265,000", "ARV: $549,246", "Est. rehab: $30,000"), and the full-details link on a line of its own so it is easy to tap. The due-diligence line says "All numbers are estimates. Please verify everything with your own due diligence." and the rates line names only the rate behind a profit figure the text shows ("Rate used: hard money 12% interest + 2 points for the flip." or "... DSCR 7% interest (30 yr) for buy and hold."; both are named only when both figures are shown). Under the flip profit a line says "That profit is after financing, holding (about 70 days) and closing costs." (the days are the ones the listing's own math used, shown in months past 100 days; with no days it just says "holding").

**Profit only when it is big.** `{{breakdown}}` (the flip profit line) shows only if the listing's flip profit is at least $30,000 and more than 1% of the asking price; otherwise it is left out and the buyer makes their own offer. Both minimums are on the Campaigns screen (saved with your defaults). Buy and hold is shown only above 8% cash-on-cash (a year of the listing's cash flow divided by the cash put in: 25% down for a buy-and-hold investor plus the rehab estimate), and only when holding makes more money than flipping: its cash-on-cash has to beat the flip profit divided by a flipper's cash in (15% down plus rehab; 10% when the listing calls the flip tight, and the flip line says which). The down payments are whatever the listing's own math used (InvestorLift says 20%); your 15% (10% if tight) for a flip and 25% for a hold are only used when the listing does not say. All of these and the 8% are editable on the Campaigns screen. The rental cap rate is no longer put in texts. When the breakdown shows, it ends with the loan rates InvestorLift used (hard money for the flip against the DSCR / long-term loan for the hold), for example "Example rates used: hard money 12% interest + 2 points vs DSCR 7% interest (30 yr)." These only ever appear in the second text.

**Works for both.** When InvestorLift says a deal works for flippers and for landlords, and the buy-and-hold cash-on-cash return is above 8% (the same setting as the profit rule), the first text adds "It works for both flip and buy-and-hold investors." (`{{fit}}`); otherwise nothing is added.

Deal words: `{{address}} {{city}} {{state}} {{county}} {{price}} {{arv}} {{rehab}} {{numbers}} {{extras}} {{type}} {{link}} {{breakdown}}` (`{{numbers}}` is "Asking $X. ARV $Y. Est. rehab $Z." with only the figures the deal has; `{{extras}}` is "We have the address and photos ready for you." only when both exist). Do-not-call and opted-out contacts are never in a campaign.

**When a buyer answers.** Under the message, choose what happens: *I approve each follow-up* (the default: anything that is not a clear no gets a drafted follow-up with the asking price, ARV, rehab estimate, the profit numbers, a line saying you have the address and photos (only when the deal really has them; the street address itself is held back until they ask), and your SendMyBuyer link, asking them to say if they are interested; it appears in Telegram with **Send it** / **Skip** buttons and in the hub under Campaigns, where you can edit it first), *send it by itself to a clear yes*, or nothing. Words like yes, maybe, send it, details, price are a yes; no, not interested, wrong number, pass are a no and are left alone; anything else is "unclear". In automatic mode an unclear answer is read by DeepSeek (`deepseek-chat`, the cheapest model, sent only the reply text, no name or number, up to 3 words back); if DeepSeek is not set up or answers unsure, it waits for your OK instead. To turn DeepSeek on, add a Worker secret named `DEEPSEEK_API_KEY`. A buyer who gets the follow-up is added to the deal. STOP and QUIT both always opt out and never get a follow-up. Each buyer gets at most one follow-up per campaign.

For the Telegram buttons to work, press **Send test alert** once in Settings after deploying. That tells Telegram to send button taps to your Worker.

## Several numbers

Add a number in SignalWire, then press **Scan for new numbers** in Settings. New numbers are flagged, and **Connect** points their texts and calls at your Worker. Next to each number, **Use** sets how it is used:

- **Only when I pick it**: nothing sends from it unless you choose it for a campaign.
- **Auto-rotate pool**: a campaign set to Auto-rotate spreads its texts evenly across the pool (the number that has sent the fewest in the last 24 hours goes next).
- **Reserved for a deal**: the first text to a buyer on that deal comes from it, and a campaign aimed at that deal can use "The chosen deal's own number".

A thread never changes number: replies go out from the number the person last texted or was texted from, and follow-ups stay on the number that sent the first text. A campaign can also target one deal's buyers.

## Using the dialer
1. **Recordings**: record or upload your message (20 to 30 seconds works best).
2. **Dialer**: tick the consent box, **Start session**, answer your phone and stay on the line.
3. Pick a list, **Load queue**, **Dial**. Turn on **Auto-dial** to roll straight to the next lead after each call.
4. When a person answers you are connected on your phone. Hang up on the lead from the page (or they hang up), then tag the outcome (Interested, Call back, Do not call...). Do-not-call and wrong numbers are never dialed again.
5. **End session** when you are done, or just hang up your phone.

If a greeting was not detected as a machine and you hear it, press **Drop voicemail** to play your recording right away.

## Things worth knowing
- **It is not "ringless".** The drop is a real call: the phone rings, voicemail picks up, and your recording plays after the beep.
- **Cost:** voice minutes for the lead call, plus the whole time your own phone leg stays open during a session, plus answering-machine detection fees and SMS segments. Check SignalWire's current pricing.
- **Compliance is on you.** Only text people who opted in. Prerecorded voicemail drops count as calls under US TCPA rules, so you need permission for those numbers and should scrub the Do Not Call registry. STOP replies are honored automatically. No time-of-day limit is applied until you turn on **Contact hours** in Settings (US rules generally allow 8 AM to 9 PM in the contact's own time zone).
- **Texting approval:** the app reads your Brand, Campaign and number-assignment status from SignalWire's registry. The API token needs the Messaging and Numbers scopes. If your browser shows an old version after an update, do a hard refresh.
- **Follow-ups:** each follow-up is scheduled from when the previous text actually went out, so "1 day" means a day after that person's text, not a day after you pressed send.
- **Drip sending:** each campaign has a "Drip: send 1 text every X seconds" box (default 60, change the default in Settings). The Worker's once-a-minute cron sends whichever texts are due, so spacing under about 30 seconds is approximate. Untick drip for fast batches (about 20 a minute on Cloudflare's free plan).
- **One person, one call at a time.** Voicemails are capped at roughly 80 seconds.
- Your password and the Worker URL live in your browser's local storage. Sign out in Settings on shared computers.
- Not yet verified against live SignalWire: this was built from SignalWire's documentation and tested against a simulator. Do your first calls on your own phone numbers.

## Trying it without any accounts
```bash
python3 test/serve.py
```
- `http://127.0.0.1:8791/test/app.html?seed=1`: the real UI against the real Worker code with an in-memory database and a fake SignalWire. Use the `__sim` helpers in the browser console to play SignalWire's part of a call.
- `http://127.0.0.1:8791/test/worker-test.html`: automated checks for the Worker (webhook keys, STOP handling, campaigns, the session and voicemail-drop flow, calling hours...).

## Layout
```
docs/      the GitHub Pages site (plain HTML/CSS/JS, no build step)
worker/    Cloudflare Worker (single file) + wrangler.toml
test/      browser-based test harness (not deployed)
```

MIT licensed.

## Rules

Every rule the hub follows is in [RULEBOOK.md](RULEBOOK.md). The test page checks that each rule's code exists and that a passing test proves it, so the list cannot drift from the code.

**New deal template.** A new deal campaign starts the way the PA deal ran: a clear yes is answered by itself (Settings, New deal defaults), and the follow-up gives the address, the deal link, a pictures line, the numbers, the due-diligence line and the walkthrough invitation. What a text says about pictures is per deal: fill **What texts say about pictures** in the deal's Property details (it fills {{pictures}}); empty it says the photos are in the link when the deal has photos, otherwise nothing.

**Acquisitions button (Inbox).** In a conversation, the **Acquisitions** button next to Snippets opens your text to a listing agent about a property you found. It fills in the realtor's first name from the contact and asks for the buyer entity, generalized buy box, property address, deal structure and buyer credentials (all but the address are remembered on this device). It shows how the text will read, then puts it in the text box. Nothing is sent until you press Send. On the Contacts page each row has an **Acquisitions** button (opens that person's conversation with this text ready to fill in) and a **Dispositions** button (opens it with your saved deal messages, which fill in the deal's address, numbers and link for a buyer). Neither sends anything.

Every Telegram message from the hub ends with a link that opens Outreach Hub (to that person's conversation when the message is about one).

## Email drafts (PrivateEmail)

For a buyer who asks us to email them deal info. The hub **only drafts**: it saves the email in your mailbox's Drafts folder, tells you on Telegram, and you press Send in PrivateEmail yourself. It has no way to send an email and is not for blasts (rule H35).

1. In Cloudflare, open your Worker, Settings, Variables and Secrets, and add two **secrets**: `EMAIL_USER` (the full address) and `EMAIL_PASSWORD`. Nobody types them in the hub or in chat. Optional variables: `EMAIL_IMAP_HOST` (default `mail.privateemail.com`) and `EMAIL_DRAFTS_FOLDER` (default `Drafts`).
2. Paste the new `worker/src/index.js` and press Deploy (see RULEBOOK.md, Deploying).
3. `GET /api/email/status` says whether it is ready (the address is shown masked). `POST /api/email/draft` with `{contact_id, deal, to, subject, body}` makes a draft; `GET /api/email/drafts` lists them.
4. When a buyer's text contains an email address, the Telegram alert says so, so you can ask Claude for the draft.


## Email page

**Email** in the menu (under More on a phone) shows whether the PrivateEmail mailbox is connected (address masked), the drafts the hub saved, and a button that opens the mailbox. The hub never sends email: you read the draft in the mailbox and press Send (rulebook H35, H40).

## Daily deal check

When a deal's texts are about to go out and today's check is missing, the hub asks the browser agent on your Mac to open the deal's InvestorLift source link (read-only) and waits up to 10 minutes. The agent checks in with the hub about once a minute (`POST /api/agent/ping`) and reports each deal (`POST /api/deals/<id>/check`).

- Still available: that day's texts go out.
- Gone: the deal's running campaigns are paused, its follow-ups held, and Telegram tells you. **It is still available** on the deal page lifts the hold after you looked yourself.
- Your Mac is off, or the agent cannot read the listing: the texts go on **with caution** and Telegram tells you once a day per deal that it was not checked today.

Rulebook H39. The Worker needs to be redeployed for this to apply.
