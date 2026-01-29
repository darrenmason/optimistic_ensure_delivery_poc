# Optimistic Ensure Delivery POC

Demo POC showing how to keep "instant" UI updates while safely syncing
requests even if the user closes the tab immediately after clicking.

## What it demonstrates
- Optimistic UI updates for instant feedback.
- Debounced requests to prevent double writes.
- Idempotent request IDs on the backend.
- Local queue persistence + `sendBeacon` / `fetch(..., { keepalive: true })`
  on tab close.
- File-backed server storage so state persists across refreshes/restarts.
- Multiple item ids via a selector.

## Run it locally
```bash
npm install
npm start
```

Open `http://localhost:3000`.

## Optional settings
- `FAIL_RATE` (default: `0.1`) to simulate random server failures.
  Example: `FAIL_RATE=0.4 npm start`.

## How to try it
1. Click the favorite button rapidly and watch it debounce to a single send.
2. Click favorite and immediately close the tab.
3. Re-open the page to see the queued action auto-sync.

## Notes
This is a demo POC: the server stores data in a local JSON file only.

