---
version: 1
slug: "src-screens-landingscreen-tsx"
primary_target: "src/screens/LandingScreen.tsx"
related_targets: ["src/components/layout/AppShell.tsx","src/screens/OrderScreen.tsx","src/screens/KitchenScreen.tsx","src/screens/BillingScreen.tsx"]
---

# Surface brief: Nayaro RMS product world, Modern Courtyard (marketing + app)

Scope: replacement visual world for every surface of apps/web. Marketing `/` and `/pricing` are Persuade; auth, app shell, POS, checkout, floor, kitchen, back office, subscription and the platform console are Operate; guest QR menu and online ordering are mobile-first Operate with Persuade warmth.
Audience and job: see PRODUCT.md. Proof: real product UI captured from the running app, bundled free-licence restaurant photography, the server's plan catalogue for prices. No invented customers, testimonials, logos, integrations or approvals.
Constraints: CSP same-origin assets; Devanagari wherever dish names appear; budget Android tablets 1280x800 and 1024x768, counter PCs, waiter phones, kitchen TV. First proof set (owner request): homepage, POS, checkout, kitchen, owner dashboard, pricing.

## Direction contract

THESIS: Every station opens onto the same order. Nayaro RMS is the shared courtyard of a restaurant: floor, counter, kitchen and office each work their own side of one live order, bill and day. It refuses both the blue SaaS dashboard and the rejected banknote costume; Nepal shows in the facts (rupees, fiscal year, Nepali dish names), not in ornament.

OWN-WORLD: Warm white ground (#FBFAF7) and white work surfaces, a second neutral layer for rails and toolbars, hairline dividers instead of boxes, strong warm charcoal type, and one vermilion (#C8411B family) reserved for the live amount and the single primary action. Archivo throughout: wide and heavy for marketing headlines, normal width and compact in operations, tabular figures for every rupee, count and timer; Noto Sans Devanagari beside it. A Swiss 12-column grid on marketing and a fixed module in operations. Radii 4/6/8, one popover shadow.

STORY: An owner lands, reads in one line that this runs the whole restaurant in Nepal, sees the real POS, checkout and kitchen screens working with one order flowing through them, compares three honest plans, and starts a 14-day full-access trial without a card. Inside, the cashier settles Rs 554 with Rs 1,000 and sees Rs 446 change at a glance.

FIRST VIEWPORT: Marketing: warm-white top bar; a heavy Archivo headline in the left five columns; the vermilion "Start your free trial" beside "Book a demo"; actual POS screen dominant in the right seven columns with smaller kitchen-ticket and checkout cash/change product panels, restrained layering and a sample-data caption. Restaurant photography supports the Nepal section lower on the page. The composition stacks on smaller screens. App: a compact neutral rail for operations, a slim context bar, and the station’s work first.

FORM: Newari chowk courtyard (every room opens onto one yard) disciplined by the Swiss International grid (owner steer), position 3 of the grounded list; seed:ced70b47c31fe173.

FINISH: "unreviewed and undocumented is unfinished; this build ends with the finish review, the verdict, DESIGN.md, and every shipping raster carrying its provenance"

Raises kept from the roll: one master grid (Swiss Grid); one continuous status line from floor to paid (Provenance Ribbon); the strongest surface reserved for the one live thing (Glowing Forest); the clock is live and honest (Broadcast Signal); a lit menu key shows its count (Step Row); recency is intensity on the kitchen board (Ink Basin).

## Open decisions
- Real photography of partner restaurants can replace stock later.
- The checkout reference screenshot the owner mentioned was not found on disk; checkout follows the written spec.
