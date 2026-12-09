---
name: gaming-lounge-multi-venue-builder
description: Complete blueprint and operational playbook for building, customizing, seeding, securing, and deploying unique Next.js + Supabase + Razorpay websites for gaming cafés and lounges using the shared multi-venue testing database.
---

# Gaming Lounge Multi-Venue Website Builder

Use this skill whenever building a full-stack booking, membership, and showcase website for a new gaming café / esports lounge / arcade hub.

## 1. Pre-Build Verification (Zero Redundancy & Originality)
1. **Verify Business Category First**: Open the business on Google Maps in Chrome (`browser` subagent) and confirm it is **actually a gaming café, esports arena, console lounge, or arcade hub** (not a hardware shop, document-printing cyber café, gym, hotel, or already-built venue).
2. **Extract & Visually Analyze Original Photos**:
   - Browse the business's own Google Maps Photos tab and extract **only its own** `lh3.googleusercontent.com` URLs (`=w1200` / `=s1600`).
   - Visually inspect each photo before mapping it to a zone (PCs, PS5/Xbox, Racing Sim, Pool/Snooker, Exterior, Café) — **never** reuse photos from Level Up, Virasat, or GamersHub.
3. **Capture Real Metadata**:
   - Exact business name, address, phone number, Google rating & review count, canonical Maps URL, real operating hours (update `src/lib/validators.ts` and `tests/unit.test.mjs`), and any real pricing/game titles mentioned in reviews or posters.

## 2. Reference Architecture & Stack
Clone from `c:\Users\Ameya Sharma\Downloads\virasat-gaming-lounge` (excluding `node_modules`, `.next`, `.vercel`, `.env.local`) into `c:\Users\Ameya Sharma\Downloads\<venue-slug>`:
- **Framework**: Next.js 16 (App Router, TypeScript, Tailwind CSS v4) with `next.config.mjs` security headers (`CSP`, `X-Frame-Options: DENY`, `nosniff`, `Referrer-Policy`).
- **Pages**:
  - `/` (`src/app/page.tsx`): Unique venue-specific landing page (never clone the exact same layout).
  - `/inventory`: Filterable zones, café/snacks & membership catalog + 12-photo `MapsGallery`.
  - `/book`: 3-step live booking flow with atomic station floor map, IST operating-hours validation, café add-ons, and Razorpay UPI checkout (`BookingClient.tsx`).
  - `/bookings/[id]`: Printable/shareable digital gaming pass ticket.
  - `/memberships`: Prepaid hour packs + Pass Code lookup + 6–8 digit Supabase Email OTP Pass Recovery (`MembershipClient.tsx`).
  - `/admin`: Authenticated Owner/Staff Portal (`AdminClient.tsx`).
  - `src/app/template.tsx`: Gamer-style neon scanline & entrance transition between routes.

## 3. Mandatory Design Uniqueness & Layout Rules
- **No Flash-Template Clones**: Give every venue its own color palette (`globals.css`, `icon.svg`, `Navbar.tsx`, `BookingClient.tsx`, `MembershipClient.tsx`) and a **distinct homepage layout** (e.g., Split Editorial Hero + Interactive Photo Switcher, Arcade Rate-Card Hero, Bento Hardware Showcase, Tournament Leaderboard/Titles Strip, etc.).
- **Follow `symmetrical-grid-layout`**:
  - Zero orphan cards or dangling empty columns on any breakpoint (`N = 6` -> `grid-cols-1 md:grid-cols-2 lg:grid-cols-3`, `N = 4` -> `sm:grid-cols-2 lg:grid-cols-4`, `N = 12` -> `sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4`).
  - Use `aspect-[16/10] sm:aspect-auto sm:h-28` on booking zone cards so mobile photos are never squashed.

## 4. Shared Multi-Venue Testing Database (`pgzsnovlmqrydmgddguw`)
All demo gaming cafés share the Supabase project `pgzsnovlmqrydmgddguw` (`https://pgzsnovlmqrydmgddguw.supabase.co`), isolated by `venue_slug`:
- **Env Vars (`.env.local` & Vercel Production)**:
  - `NEXT_PUBLIC_VENUE_SLUG="<venue_slug>"`
  - `NEXT_PUBLIC_SUPABASE_URL="https://pgzsnovlmqrydmgddguw.supabase.co"`
  - `NEXT_PUBLIC_SUPABASE_ANON_KEY="sb_publishable_3oOoXtJ7JXketbGQq1H7gQ_zRf1C6MQ"`
  - `SUPABASE_SERVICE_ROLE_KEY` (server-only secret — never prefix `NEXT_PUBLIC_`)
  - `NEXT_PUBLIC_RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET`, `NEXT_PUBLIC_APP_URL`
- **Seeding**:
  - Insert `services_inventory` rows with `venue_slug = '<venue_slug>'` (`ON CONFLICT (venue_slug, slug) DO UPDATE ...`).
  - Insert `stations` rows with `venue_slug = '<venue_slug>'` (`ON CONFLICT (venue_slug, code) DO NOTHING`).
- **Security**:
  - `public.is_admin()` is `SECURITY INVOKER` with `anon` execute revoked; `anon` read policies on `services_inventory` and `stations` use `USING (is_active = TRUE)` without calling `is_admin()`.
  - `create_booking_hold` and `create_station_booking_hold` are restricted to `service_role` only.

## 5. Verification & Deployment Checklist
1. `npx tsc --noEmit` (0 errors)
2. `npm run test:unit` (all unit tests pass, including updated operating hours)
3. `npm run build`
4. `npx vercel link --yes --project <venue-slug>` -> set all Vercel Production env vars -> `npx vercel deploy --prod --yes`
5. Verify live `/api/availability?serviceId=<real_uuid>&...` returns `mode: "live"` and the venue's own stations, and confirm zero leaked photos from other venues.
