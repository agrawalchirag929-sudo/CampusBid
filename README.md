# CampusBid

CampusBid is a real-time campus auction marketplace. This repository is a pnpm monorepo with the API in `apps/api`, shared contracts in `packages/shared`, and the reusable auction engine in `packages/auction-engine`.

## Requirements

- Node.js 20.19 or newer for the API (pnpm 11 tooling requires Node.js 22 or newer)
- pnpm 11.25.0 (use `corepack enable` if pnpm is not installed)
- MongoDB replica set for local API use; tests start an in-memory replica set

## Setup

```sh
pnpm install
Copy-Item .env.example .env
pnpm --filter @campusbid/api dev
```

The API listens on `PORT` (default `3000`) and exposes `GET /health`.

## Authentication setup

The API requires separate 32 character `JWT_SECRET` and `MAIL_OUTBOX_KEY` values, a `COOKIE_NAME`, and a comma
separated `CORS_ORIGINS` allowlist. `COOKIE_DOMAIN` is optional; when unset,
refresh cookies are host-only. In development, signup and resend-verification
messages are dispatched from the Mongo-backed outbox by the console mail provider. Run the worker with `pnpm --filter @campusbid/api mail:worker`. Seed the BMSCE college with
`pnpm --filter @campusbid/api college:seed`, then grant an administrator from
the CLI with `pnpm --filter @campusbid/api admin:grant <email>`. Admin grants
require an existing verified account. See [docs/AUTH.md](docs/AUTH.md) for the
token lifecycle and current security boundaries.

## Bid engine

The reusable engine lives in the auction-engine workspace package. The API
imports it through its package entry point; the engine build emits ESM and
TypeScript declarations to dist before API checks and tests. Bids are accepted
through one conditional MongoDB update and stored in the same transaction as
the auction change. The engine also handles bidder-scoped idempotency,
anti-sniping extensions, scheduled activation, and idempotent closing.

## Listings and auctions

Listings and auctions are scoped to the authenticated user’s college. Sellers
create both records together; uploads use short-lived signed Cloudinary
parameters for the college’s fixed folder. Configure `CLOUDINARY_CLOUD_NAME`,
`CLOUDINARY_API_KEY`, and `CLOUDINARY_API_SECRET` to enable photo signing.

The auction worker polls for scheduled starts and due closes every five seconds.
Run it separately with `pnpm --filter @campusbid/api auction:worker`, or set
`RUN_WORKER=true` on one API instance to run activation, closing and the mail
outbox worker in-process. Multiple auction workers are safe to run together;
the mail outbox deduplicates notification events across API instances.

For local demos, run `pnpm --filter @campusbid/api auction:seed`. It creates 25
BMSCE-style listings and verified seller/buyer accounts. Newly generated demo
passwords are printed once at creation; existing demo account passwords are not
changed or printed again. The seed refuses to run in production.

## Build and test

Install the frozen workspace dependencies, then build the packages before
running checks. Integration tests start an in-memory MongoDB replica set so
transaction behavior is exercised without a standalone MongoDB server.

```sh
pnpm install --frozen-lockfile
pnpm build
pnpm lint
pnpm typecheck
pnpm test
```

## Joining from another institution

Anyone can request an institution on the signup screen. A request only adds a domain to the review queue. Before approval, independently verify the institution name and exact student email domains with its official directory or IT office. Never approve shared public email providers. With the API environment configured, run these commands from apps/api, replacing the example with verified values.

```sh
pnpm institutions list
pnpm institutions approve example "Example Institute" students.example.edu
```

Pass additional verified domains for the same institution as extra arguments on that command. Approval creates a new institution. Students can then sign up and verify their email. Listings stay within that institution.

## Dashboard

One verified account can buy and sell. Searches are saved per account in the current browser. List similar starts a new draft with fresh photos and dates required. Sales value counts confirmed handovers and does not track bank settlements.

Dashboard Overview also shows Campus finds and the four soonest-ending active auctions for the signed-in institution.

After a confirmed handover, open Dashboard → Exchanges to rate the other participant from 1 to 5. Each participant can submit once. Both scores become visible to the pair after both submit. Ratings are private and do not affect public profiles.

## Private exchange chat

After an auction ends, the winning bidder and seller can open Dashboard → Exchanges and choose Message buyer or Message seller. Agree on a public pickup point and share the collection code only at handover. Each conversation holds up to 200 messages of 500 characters each, including after collection.

Socket.IO signals a change to each participant’s dashboard. The authenticated API returns the conversation. Open chats also refresh every eight seconds and unread indicators every fifteen seconds, including across API instances. Set VITE_SOCKET_URL for a separate realtime host.

Report flags a received message for campus administrators. It does not expose the surrounding conversation.

## Trust and moderation

On an auction, expand Seller profile for the campus email verification badge, join month and number of confirmed handovers. Verification means the member verified their institution email. It does not prove current enrolment. Profile shows the signed-in member's own collection and sale counts. Ratings remain visible only to the exchange participants.

Administrators can open Dashboard → Moderation to review the first 50 outstanding flags from their institution. Mark reviewed records the reviewer and date and removes that message from the queue. It does not suspend the sender or delete the message. Suspend access and Restore access are separate actions, also available through Manage members. Administrator accounts are protected from these controls. Suspension revokes refresh sessions and blocks authenticated API access. A connected socket may remain open until token expiry.
