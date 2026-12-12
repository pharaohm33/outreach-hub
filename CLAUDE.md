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
- Deploying the Worker: paste `worker/src/index.js` into the Cloudflare editor and press Deploy (see the Deploying section of RULEBOOK.md). The page goes live on push.
