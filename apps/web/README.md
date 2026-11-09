# CampusBid web

## Local development

Build the shared package once, then run the web app and API in separate terminals:

```sh
pnpm --filter @campusbid/shared build
pnpm --filter @campusbid/web dev
pnpm --filter @campusbid/api dev
```

The browser calls same-origin `/api`. Vite forwards those requests to
`http://localhost:3000` and removes the `/api` prefix. Refresh cookies remain
host-only and are sent by the browser through the dev proxy.

Copy `.env.example` to `.env.local` and set `VITE_SOCKET_URL` to the API origin
(for local development, `http://localhost:3000`). Socket.IO connects directly
to that backend with the current in-memory access token in the handshake.

## Demo flow

- Sign in with a verified college account, then open **Browse** to filter and
  page through active and scheduled auctions.
- Open an auction for the live price, corrected countdown, bid feed and bid
  form. Each bid includes a generated idempotency key and its result is decided
  by the server.
- Sellers can create an auction with up to six signed Cloudinary uploads.
- **My account** shows your auctions and bids. Winning bids include the
  handover code; sellers confirm a completed exchange from an ended auction.

To populate a development database, run:

```sh
pnpm --filter @campusbid/api auction:seed
```

The script prints its demo credentials once; use the seller account to create
auctions and the buyer account to bid.

## Vercel

Set the Vercel project root to `apps/web` and configure `BACKEND_URL` to the
backend origin without a trailing slash. The supported `vercel.ts` configuration
uses a normal external rewrite for `/api/*` and a fallback for client-side routes.
Vercel's programmatic config is used because static `vercel.json` cannot resolve
environment variables at configuration time.

Set `VITE_SOCKET_URL` to the backend origin in the Vercel project's build
environment. HTTP requests use the same-origin `/api` rewrite, while WebSocket
connections use this direct backend URL.
