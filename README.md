Evencia
Every event. A beautiful experience.
Multi-tenant booking, event and client management for event teams: planners, venues, caterers, decorators and studios.

---

## Contents
1. [What it is](#what-it-is)
2. [Quick start](#quick-start)
3. [Demo accounts and useful links](#demo-accounts-and-useful-links)
4. [Features](#features)
5. [How it works](#how-it-works)
6. [Project structure](#project-structure)
7. [Configuration](#configuration)
8. [Integrations](#integrations)
9. [Roles and permissions](#roles-and-permissions)
10. [API overview](#api-overview)
11. [Security notes](#security-notes)
12. [Deploying](#deploying)
13. [Troubleshooting](#troubleshooting)
14. [Known limitations and roadmap](#known-limitations-and-roadmap)

## What it is
Evencia lets an event business run its whole client-facing operation from one place:

- **Customers** book services online (or through a public page and embeddable widget), manage their own bookings, buy packages and leave reviews.
- **Teams** run a calendar, a daily agenda, a guest list with seating and door check-in, tasks, budgets, vendors, quotes and invoices.
- **Owners** see revenue, utilization, forecasts and customer insights, and control rules, branding, notifications, plans and integrations.

Many organizations share one deployment. Each is a **tenant**: every table carries an `OrganizationId` and every query is filtered by the organization inside the sign-in token.

**Stack:** React 18 + Vite (web) · Node.js + Express (API) · Sequelize ORM on SQL (SQLite for development, PostgreSQL or MySQL for production). MongoDB from classic MERN is replaced by SQL because scheduling needs transactions, constraints and joins.

## Quick start
You need **Node.js 18 or newer**. Use two terminals.

```bash
# Terminal 1: API
cd server
cp .env.example .env          # Windows PowerShell: copy .env.example .env
npm install
npm run seed                  # loads demo data and RESETS the database
npm run dev                   # http://localhost:4000

# Terminal 2: web app
cd client
npm install
npm run dev                   # http://localhost:5173
```

Open http://localhost:5173 and sign in with a demo account below.

> **After every upgrade run `npm run seed` again.** The database layout changes between versions and tables are created with `sequelize.sync()`, which does not add new columns to existing tables. The API prints a warning at start-up when your database is older than the code.

**Optional: PostgreSQL** (from the project root)
```bash
docker compose up -d
# then add to server/.env
DATABASE_URL=postgres://evencia:evencia@localhost:5432/evencia
# and run: npm run seed
```

## Demo accounts and useful links
Organization code **`demo`**, password **`password123`**.

| Account | Role | Use it to see |
|---|---|---|
| `owner@demo.com` | owner | everything, including settings, plan, reports |
| `staff@demo.com` | staff | calendar, own hours, own bookings, tasks |
| `customer@demo.com` | customer | booking, packages, reviews, own account |

| Link | What it is |
|---|---|
| `/login`, `/signup` | Sign in, create a new organization |
| `/join/<code>` | Customer sign-up for an organization (`/join/demo`) |
| `/b/<code>` | Public booking page, no account needed (`/b/demo`) |
| `/embed/<code>` | The same page as an embeddable widget |
| `/m/<token>` | Private link to view, move or cancel one booking |
| `/rsvp/<token>` | Guest RSVP page for an event |
| `/q/<token>` | Client quote page with accept or decline |
| `/invite?token=` | Accept a team invitation |

## Features

### Booking and scheduling
- Services with duration, buffer time, price, category, color, group capacity and an optional approval step
- Weekly working hours, **special days** (different hours or closed), staff **time off with approval**, and organization-wide closed dates
- Free-slot finder with **"any available team member"** and a **next available times** finder
- **Rooms and resources** with conflict checks
- Extras (add-ons), intake questions per service, repeating bookings (every 1, 2 or 4 weeks, up to 12 sessions)
- Booking rules: minimum notice, booking window, customer cancellation window
- **Race-safe booking:** concurrent requests for the same person are serialized in a transaction
- Reschedule, cancel (with reasons), no-show tracking, bulk actions, **private manage link** for guests
- Waitlist with automatic "a time opened up" alerts
- Calendar with day, week and month views, drag-to-reschedule, click-to-book, time off and closed dates shaded

### Events
- Events with status, budget, capacity, countdown, checklist with **task assignment**, and a **run-of-show timeline**
- **Guest list** with RSVP links, party size, dietary needs, CSV import, emailed invitations and messages to guests
- **Seating plan** (tables, seat counts, over-capacity warnings) and **door check-in mode**
- **Budget and expenses** linked to a **vendor directory**, with profit and loss and a spending chart
- Duplicate an event with its checklist and timeline; print guest list, seating plan and run of show

### Money
- **Quotes** with line items and tax, accepted online by typed signature, then turned into **invoices** (printable, emailable)
- Coupons, **gift cards**, **prepaid packages** (credits restored on cancellation), **loyalty tiers** with automatic discounts
- Payment tracking (unpaid, paid, refunded), receipts, optional **Stripe Checkout** payment links with a signed webhook
- Plans with enforced limits (team size, bookings per month)

### Customers and reviews
- Customer directory with tags, private notes, spend and no-show counts, blocking (manual or automatic after N no-shows), CSV import and export
- Reviews with ratings, replies from the team, and hide/show on the public page
- Announcements by audience (all, upcoming bookings, tag, win-back)

### Insight
- Dashboard: revenue, bookings, status mix, booking sources, cancellation reasons, busiest-times heatmap, **8-week revenue forecast**, team utilization and commissions, customer insights (repeat rate, lifetime value, top customers)

### Notifications
- **Live** in-app notifications (Server-Sent Events) with a bell, inbox, filters and optional desktop alerts
- Per-user preferences for each type across in-app, email and SMS, plus quiet hours
- **Editable message templates** per organization
- Scheduled messages: reminders at several lead times, review request after a visit, Monday weekly summary for owners, daily agenda for team members

### Integrations and platform
- Signed **webhooks** with a delivery log and resend, read-only **REST API** with API keys, **calendar subscription feed** (Google, Apple, Outlook), `.ics` per booking
- **Embeddable widget**, public booking page with your brand color, logo and welcome text
- Installable app (PWA) with an offline shell

### Security, privacy and accessibility
- Password hashing (bcrypt), JWT sessions, **two-factor authentication** (authenticator app), lockout after repeated failures, **sign out of all devices**, sign-in history
- Download or delete your own data, audit log with filters and CSV export
- Text size, high contrast and reduce-motion options, skip link, keyboard shortcuts (`?`), command palette (`Ctrl/Cmd + K`), light and dark themes

## How it works
```
Browser (React SPA)  --/api/* with Bearer JWT-->  Express API  -->  Sequelize  -->  SQL database
        ^                                              |
        |-- Server-Sent Events (live notifications) ---|--> background jobs (every 10 minutes)
```
- **Tenancy:** the JWT carries `uid`, `org`, `role` and a token version. Every route scopes queries by `OrganizationId`.
- **Slots:** a slot is free when it is in the future, inside working hours (or a special day), not on a closed date or approved time off, outside notice and window rules, and does not collide with another booking (padded by buffer). Group services count seats instead of blocking.
- **Booking:** one transaction locks the staff row, re-checks everything, applies add-ons, coupon or loyalty discount, gift card or package credit, then creates the booking (or the whole series).
- **Notifications:** `notify()` writes the in-app record, pushes it live, then sends email or SMS according to the user's preferences and quiet hours.
- **Time zones:** each organization stores a fixed UTC offset in minutes (India is 330).

## Project structure
```
evencia/
  docker-compose.yml            PostgreSQL 16 for local use
  server/
    .env.example
    src/
      index.js                  app setup, error handler, schema check, jobs
      db.js                     models and associations
      auth.js                   tokens, role guards
      seed.js                   demo data (resets the database)
      jobs.js                   reminders, follow-ups, digests, daily agenda
      lib/                      booking, schedule, notify, templates, realtime,
                                webhooks, plans, audit, crud, totp
      routes/                   auth, account, resources, appointments, public,
                                extra, extra2, extra3, extra4, v1, stripe
  client/
    index.html, vite.config.js
    public/                     manifest, service worker, icon
    src/
      App.jsx                   shell, navigation, routes, shortcuts
      api.js, brand.js, ui.jsx, charts.jsx, palette.jsx, notifications.jsx,
      drawer.jsx, components.jsx, styles.css
      pages/                    Auth, Bookings, Book, Calendar, Dashboard, Manage,
                                More, Extras, Admin, Business, Sales, Notif, Public
```

## Configuration
Copy `server/.env.example` to `server/.env`.

| Variable | Purpose |
|---|---|
| `PORT` | API port (default 4000) |
| `JWT_SECRET` | **Required in production.** Long random string used to sign sessions |
| `CLIENT_ORIGIN` | Browser origin allowed by CORS, and used in emailed links |
| `API_ORIGIN` | Public API address used in calendar feed links (optional) |
| `DATABASE_URL` | Empty for SQLite, or `postgres://...` / `mysql://...` |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `MAIL_FROM` | Real email. Without them, emails are printed in the API terminal |
| `TWILIO_SID`, `TWILIO_TOKEN`, `TWILIO_FROM` | Text messages. Without them, texts are printed in the API terminal |
| `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET` | Online payment links and the payment webhook |
| `NODE_ENV=production` | Hides database error details and enforces stricter webhook URL checks |

## Integrations
- **Webhooks** (Admin, Webhooks): events `booking.created`, `booking.status_changed`, `booking.rescheduled`, `quote.accepted`, `quote.declined`, `ping`. Each request is signed: verify `X-Evencia-Signature: sha256=<HMAC-SHA256 of the raw body with your secret>`.
- **REST API** (Admin, API keys): send `X-API-Key: evc_...`. Read-only: `GET /api/v1/services`, `/api/v1/appointments?from=&to=&status=`, `/api/v1/slots?serviceId=&staffId=&date=YYYY-MM-DD`.
- **Stripe:** set the two keys, then use "Pay online" on a booking. Point a Stripe webhook for `checkout.session.completed` at `POST /api/stripe/webhook`.
- **Calendar feed:** Profile, Calendar feed. Subscribe from any calendar app.
- **Embed:** Settings shows an `<iframe>` snippet. When hosting, allow framing from your site.

## Roles and permissions
| Role | Can do |
|---|---|
| **owner**, **admin** | Everything: services, events, team, settings, quotes, invoices, reports, integrations. Only the owner can change the plan |
| **staff** | Own hours and special days, time-off requests, own bookings, calendar, customers, events, guests, tasks |
| **customer** | Book, reschedule or cancel own bookings (within rules), packages, reviews, own account and data |

## API overview
All routes are under `/api` and need `Authorization: Bearer <token>` unless noted. Errors are `{ "error": "message" }`.

| Area | Examples |
|---|---|
| Auth (public) | `POST /auth/login`, `/auth/register-org`, `/auth/register`, `/auth/forgot-password`, `/auth/accept-invite` |
| Account | `GET /auth/me`, `PUT /auth/me`, `/auth/2fa/*`, `POST /auth/logout-all`, `GET /auth/me/export` |
| Booking | `GET /appointments`, `POST /appointments`, `GET /appointments/slots`, `GET /appointments/next-available`, `PATCH /appointments/:id`, `/reschedule`, `/payment`, `POST /appointments/bulk` |
| Catalog | `/services`, `/addons`, `/questions`, `/resources`, `/coupons`, `/giftcards`, `/packages` |
| Team | `/team`, `/team/:id/availability`, `/timeoff`, `/overrides`, `/holidays`, `/invites` |
| Events | `/events`, `/tasks`, `/guests`, `/tables`, `/sessions`, `/expenses`, `/vendors`, `/events/:id/clone` |
| Sales | `/quotes`, `/invoices`, `/customer-packages` |
| Insight | `/reports/summary`, `/reports/staff`, `/reports/customers`, `/audit` |
| Notifications | `/notifications`, `/notifications/stream` (SSE), `/notification-prefs`, `/notification-templates` |
| Public (no token) | `/public/:slug/*`, `/public/manage/:token/*`, `/public/rsvp/:token`, `/public/quote/:token` |

## Security notes
- Passwords: bcrypt. Sessions: signed JWT with a per-user token version, so "sign out of all devices" works immediately.
- All input is validated with Zod; queries are parameterised; every tenant query is scoped by organization.
- Rate limits on authentication, public pages and the API; account lockout after 5 failed sign-ins (15 minutes).
- API keys and invitation, reset and manage tokens are stored hashed or are single-purpose random values.
- **Before production:** set a strong `JWT_SECRET`, serve over HTTPS, move to migrations, encrypt two-factor secrets at rest, and review the limitations below.

## Deploying
1. Use PostgreSQL (`DATABASE_URL`) and set `NODE_ENV=production`, `JWT_SECRET`, `CLIENT_ORIGIN`.
2. Build the web app: `cd client && npm run build`, then serve `client/dist` from a static host or from Express, with all routes falling back to `index.html`.
3. Run the API with a process manager (`npm start`) behind HTTPS. Keep one API instance, or move the live-notification hub to a shared store (for example Redis) before scaling out.
4. Replace `sequelize.sync()` with migrations (for example `sequelize-cli`).
5. Configure SMTP, and optionally Twilio and Stripe.

## Troubleshooting
| Problem | Fix |
|---|---|
| Error when saving, or the API warns about missing columns | Stop the API, run `npm run seed`, start it, sign in again |
| `sqlite3` fails to install | Use Node 18 or 20 LTS, or use PostgreSQL |
| Login page shows network errors | The API is not running (check Terminal 1) |
| Port already in use | Change `PORT` in `server/.env` and the proxy in `client/vite.config.js` |
| No time slots appear | The person has no working hours that weekday: set them under Team & hours |
| Emails or texts do not arrive | Without SMTP or Twilio settings they are printed in the API terminal |
| The widget will not load on another site | Allow framing from that site on your hosting |

## Known limitations and roadmap
- **Not run end to end by the author of this package.** Server and client files pass syntax and import checks only, so expect small fixes on first run. Stripe, Twilio and the live stream need real keys or a running server to verify.
- Tables are created by `sequelize.sync()`; there are no migrations yet.
- Time zones are a fixed UTC offset per organization, so daylight saving is not handled. Calendar drag-and-drop uses the browser's time zone while the server validates in the organization's.
- Payments beyond Stripe links (cash, bank transfer) are marked by hand. Plans only set limits; no billing is connected.
- Two-factor secrets are stored unencrypted. The live stream passes the token in the URL (EventSource cannot send headers). Webhook URLs are checked for obvious internal addresses but DNS rebinding is not prevented.
- Quote acceptance is a typed name plus timestamp and network address, which is not a certified electronic signature.
- Guest booking trusts the email entered; add email verification before opening it widely.
- Ideas for next: migrations, automated tests, multi-location, memberships with recurring billing, two-way calendar sync, translations.