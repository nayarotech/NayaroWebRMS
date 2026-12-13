# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

- **Restaurant owners** in Nepal (Kathmandu, Pokhara, Biratnagar, Urlabari and smaller towns): check sales, approve discounts, run end of day, often from home on a phone or laptop. Not technical.
- **Managers**: menu, stock, staff, corrections, reports; desktop during the day.
- **Cashiers**: tables, takeaway, billing, payments, cash drawer, customer credit; at the counter on a laptop/PC or a landscape Android tablet, at peak hours, fast.
- **Waiters**: tables and orders on their own phones or a shared tablet; cannot take money.
- **Kitchen staff**: the ticket board and dish availability on a wall TV/monitor or a tablet, read from a distance with busy hands.
- **Guests**: browse the QR table menu and place online pickup/delivery orders on their phones.
- **Nayaro operators**: the platform console at `/admin` (restaurants, sign-ups, website analytics, activity).
- **Prospective buyers**: restaurant owners evaluating the product on the public website.

## Product Purpose

Nayaro RMS is a multi-tenant, browser-based restaurant management and POS system for Nepal: floor plan, orders, kitchen tickets, tax invoices, split/credit payments, cash drawer, end-of-day Z report, menu, set menus and offers, inventory by recipe, expenses, customers and loyalty, staff duties, payroll, guest QR menu and online ordering. Success: a restaurant replaces order pads, a shouted kitchen, a calculator and a closing notebook with one system every station shares, and the numbers add up.

## Positioning

The web edition of the Nayaro RMS desktop application, carrying the same business rules: Nepali fiscal-year invoice numbering with VAT, service charge, PAN and rounding to the paisa; bilingual English/Nepali dishes on every screen; nothing is quietly deleted (voids, reversals, refunds with reasons, shown at end of day); every station sees the same live board; runs on hardware the restaurant already owns.

## Operating Context

- Devices (confirmed): budget Android tablets (10–11" landscape, often 1280×800, Chrome); Windows laptops/PCs at the counter with receipt printers (80 mm, 58 mm or A4 browser printing); waiters' phones; a TV or monitor in the kitchen.
- Networks can be unreliable; realtime via Socket.IO with a connection badge and safe retries (idempotency keys).
- Peak service hours: speed, accuracy and touch matter more than ornament.
- Business days follow each restaurant's own time zone; currency NPR (₨ / Rs).

## Capabilities and Constraints

- Roles: Owner, Manager, Cashier, Waiter, Kitchen, plus service duties (take orders, manage kitchen). The UI hides what a role cannot use; the server enforces it.
- Subscriptions: three cumulative plans (Starter, Standard, Pro) resolved by one server-side entitlement engine. Every new restaurant gets a 14-day full-access (Pro-equivalent) trial with no card. Lifecycle: trialing, active, payment pending, past due, grace, suspended, cancelled, expired. An expired restaurant becomes read-only, never deleted, and in-progress orders and payments can always be completed. Existing restaurants are grandfathered to full access.
- Self-service registration at `/register` with email verification.
- Payments are recorded (cash, QR/wallet, card, customer credit, split) but the product does **not** integrate with eSewa, Fonepay, Khalti or card terminals: digital and card payments are confirmed by the cashier, never "verified".
- Not IRD-approved. Tax invoices, fiscal-year numbering, VAT and PAN exist, but electronic invoicing approval and CBMS integration are pending and must be labelled as such everywhere.
- Strict CSP: scripts and images from same origin only (plus OpenStreetMap tiles). No hotlinked assets; fonts self-hosted.
- Backend and schema changes are allowed only for subscriptions, entitlements and approved checkout work; billing, tax and tenant-isolation rules stay as they are.

## Brand Commitments

- Product name **Nayaro RMS**, an independent product brand. "by Nayaro Technology" attribution stays (subtle). The corporate Nayaro blue/navy identity is **not** binding on the product (owner decision, 2026-12-13).
- Bilingual: English primary with Nepali (Devanagari) dish and category names.
- Voice: plain, specific, restaurant language ("Send to kitchen", "Close the day"), no hype.
- Visual direction **Modern Courtyard** (owner decision, 2026-12-13): warm white and neutral surfaces, strong charcoal type, one vermilion accent, precise Swiss-style grid, confident editorial type on marketing, compact type in operations, real restaurant photography and real product screenshots, minimal decoration, restrained radii and shadows, high density. Nepali inspiration stays subtle: no literal architecture, cultural ornament, banknote or security-print motifs, and no large dark backgrounds.

## Evidence on Hand

- Real product, runnable locally with demo restaurants (Himalayan Kitchen, Everest Café) and synthetic demo data.
- Contact: info@nayaro.tech, +977 9807381017. Links: nayaro.tech, flow.nayaro.tech, games.nayaro.tech.
- Pricing: official Nepal market prices live in the database-backed plan catalogue (Starter NPR 999/month or 9,999/year, Standard NPR 1,499/month or 14,999/year, Pro NPR 1,999/month or 19,999/year). Prices remain editable in the administration console, yearly savings are calculated from catalogue values, and nothing is charged automatically. Historical payment records, paid periods and explicitly locked prices are preserved. 14-day full-access trial, no card. "Ask for a quote" and "Book a demo" forms stay.
- Photography: free-license stock (Unsplash/Pexels licence), downloaded and self-hosted, is permitted (confirmed 2026-12-13). Product UI remains the primary proof.
- **Absent, never fabricate**: customer counts, testimonials, customer logos, partner logos, certifications, benchmarks, payment-provider integrations.

## Product Principles

1. Service speed beats decoration: the busiest hour is the design target.
2. Every station sees the same truth, in the form that station needs.
3. Money is handled honestly: show what happened, who did it, and why.
4. Works on what the restaurant already owns: budget tablets, old laptops, phones, a kitchen TV.
5. Nepali where it matters: dish names, fiscal year, VAT/PAN, rupees.

## Accessibility & Inclusion

WCAG 2.2 AA target. Status never by colour alone. Touch targets sized for gloved/greasy hands on POS and kitchen. Reduced-motion respected. Devanagari renders correctly everywhere dish names appear.
