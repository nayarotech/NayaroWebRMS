---
name: Nayaro RMS
description: Modern Courtyard — warm, precise restaurant operations for Nepal.
colors:
  vermilion: "#c93a1b"
  vermilion-hover: "#b0310f"
  vermilion-strong: "#a82f13"
  vermilion-text: "#b8361a"
  courtyard: "#faf9f6"
  surface: "#ffffff"
  surface-quiet: "#f5f4f0"
  neutral-tint: "#ebe8e2"
  charcoal: "#1c1a17"
  text-secondary: "#2a2723"
  muted: "#5f5951"
  muted-secondary: "#67615a"
  hairline: "#e8e5df"
  control-border: "#c9c3b9"
  control-border-hover: "#a9a297"
  status-available: "#6f6961"
  status-occupied: "#2d5da8"
  status-preparing: "#a35c00"
  status-ready: "#1e7a4c"
  danger: "#b42318"
  dark-courtyard: "#141311"
  dark-surface: "#1c1a18"
  dark-surface-quiet: "#191715"
  dark-charcoal: "#f3f1ec"
  dark-muted: "#aaa399"
  dark-hairline: "#2c2925"
  dark-control-border: "#48433c"
  dark-selected: "#ece6dc"
  dark-vermilion-text: "#ff8a63"
typography:
  display:
    fontFamily: "Archivo Variable, Noto Sans Devanagari Variable, Noto Sans Devanagari, system-ui, -apple-system, Segoe UI, sans-serif"
    fontSize: "1.625rem"
    fontWeight: 700
    lineHeight: "2rem"
  marketing-display:
    fontFamily: "Archivo Variable, Noto Sans Devanagari Variable, system-ui, sans-serif"
    fontSize: "4.25rem"
    fontWeight: 700
    lineHeight: 0.98
    letterSpacing: "-0.025em"
    fontVariation: "'wdth' 112"
  title:
    fontFamily: "Archivo Variable, Noto Sans Devanagari Variable, Noto Sans Devanagari, system-ui, -apple-system, Segoe UI, sans-serif"
    fontSize: "1.25rem"
    fontWeight: 600
    lineHeight: "1.625rem"
  heading:
    fontFamily: "Archivo Variable, Noto Sans Devanagari Variable, Noto Sans Devanagari, system-ui, -apple-system, Segoe UI, sans-serif"
    fontSize: "1rem"
    fontWeight: 600
    lineHeight: "1.375rem"
  body:
    fontFamily: "Archivo Variable, Noto Sans Devanagari Variable, Noto Sans Devanagari, system-ui, -apple-system, Segoe UI, sans-serif"
    fontSize: "0.875rem"
    fontWeight: 400
    lineHeight: "1.3125rem"
    fontFeature: "'lnum' 1, 'tnum' 1"
  caption:
    fontFamily: "Archivo Variable, Noto Sans Devanagari Variable, Noto Sans Devanagari, system-ui, -apple-system, Segoe UI, sans-serif"
    fontSize: "0.75rem"
    fontWeight: 600
    lineHeight: "1.0625rem"
  serial:
    fontFamily: "Archivo Variable, system-ui, sans-serif"
    fontSize: "12px"
    fontWeight: 600
    fontVariation: "'wdth' 92"
    fontFeature: "'lnum' 1, 'tnum' 1"
rounded:
  control: "4px"
  card: "6px"
  panel: "8px"
spacing:
  touch: "44px"
  topbar: "52px"
  sidebar: "224px"
  sidebar-collapsed: "64px"
  rail: "72px"
  page: "1440px"
  marketing: "1240px"
components:
  button-primary:
    backgroundColor: "{colors.vermilion}"
    textColor: "{colors.surface}"
    rounded: "{rounded.control}"
    height: "40px"
    padding: "0 14px"
  button-primary-hover:
    backgroundColor: "{colors.vermilion-strong}"
  button-secondary:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.text-secondary}"
    rounded: "{rounded.control}"
    height: "40px"
    padding: "0 14px"
  text-field:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.charcoal}"
    rounded: "{rounded.control}"
    height: "40px"
    padding: "0 12px"
  rail:
    backgroundColor: "{colors.surface-quiet}"
    textColor: "{colors.text-secondary}"
    width: "{spacing.sidebar}"
  rail-item-active:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.charcoal}"
    rounded: "{rounded.control}"
  card:
    backgroundColor: "{colors.surface}"
    rounded: "{rounded.card}"
  badge:
    backgroundColor: "{colors.neutral-tint}"
    textColor: "{colors.muted}"
    rounded: "{rounded.control}"
    typography: "{typography.caption}"
  payment-tile-selected:
    backgroundColor: "{colors.charcoal}"
    textColor: "{colors.surface}"
    rounded: "{rounded.card}"
---

# Design System: Nayaro RMS

## Overview

**Creative North Star: "Modern Courtyard"**

Modern Courtyard is a warm, precise restaurant workspace: white working surfaces open onto a quiet warm-white ground, with charcoal type and a single vermilion action. Swiss-grid discipline supplies alignment and rhythm; Nepal appears in rupees, fiscal-year references and bilingual dish names. The identity is independent of Nayaro Technology’s corporate palette.

Marketing persuades with confident Archivo typography and actual product screens. Operational surfaces prioritize the current order, ticket, bill and task. The user-approved merge retains bilingual content, clear statuses, accessible controls and honest financial presentation while retiring the banknote imagery, ornamental serials, specimen stamps and rotated seals of the previous direction.

**Key Characteristics:**
- Warm neutrals, charcoal text and restrained vermilion emphasis.
- One Archivo family, Noto Sans Devanagari fallback and tabular operational figures.
- Compact operational layouts, hairline separation and restrained 4/6/8px radii.
- Actual application captures as product proof, with sample-data captions.
- Text and icons carry operational status alongside color.

## Colors

Warm white and charcoal establish the working environment; vermilion provides selective emphasis.

### Primary

- **Vermilion** (#c93a1b): primary actions and live operational emphasis. Shared Button hover/pressed uses #a82f13; other accent controls use the #b0310f hover token. Accent text is #b8361a on light surfaces and #ff8a63 on dark surfaces.
- **Selected ink** (#1c1a17 on light, #ece6dc on dark): selected tabs, segments and payment tiles, paired with white or charcoal labels respectively.

### Neutral

- **Courtyard** (#faf9f6), **Surface** (#ffffff) and **Quiet Surface** (#f5f4f0) form the light-theme layers. Charcoal text is #1c1a17, secondary text #2a2723 and muted text #5f5951.
- Hairline #e8e5df separates content; control borders use #c9c3b9 and hover #a9a297.
- Dark theme uses ground #141311, surface #1c1a18 and quiet surface #191715; text #f3f1ec, muted #aaa399, hairline #2c2925 and control border #48433c. The primary fill remains vermilion so white button labels keep their intended contrast.

### Status

Available #6f6961, occupied #2d5da8, preparing #a35c00, ready #1e7a4c and payment #c93a1b. Danger uses #b42318. Dark-theme status colors lighten independently through the semantic tokens. These are state signals, not a second brand palette.

**The One Live Action Rule.** Use vermilion for the primary action and operational emphasis; selection uses charcoal on light surfaces and warm paper on dark surfaces.

**The Mark-and-Word Rule.** Operational status must remain understandable through its text and icon, without color alone.

## Typography

**Display / Body / Figures:** Archivo Variable, with Noto Sans Devanagari Variable, system-ui and sans-serif fallbacks. Marketing display uses 112% width and −0.025em tracking; operational copy uses normal width. Money, counts and timers use lining tabular figures by default. `font-mono` is a compatibility class for tabular Archivo, not a separate face.

### Hierarchy

- **Marketing display:** responsive 2.75rem to 4.25rem in the landing hero, weight 700, line-height 0.98. Other marketing sections use their own established 2–2.75rem heading sizes.
- **Display:** 1.625rem / 2rem, weight 700, operational page titles.
- **Title:** 1.25rem / 1.625rem, weight 600, summaries and prominent values.
- **Heading:** 1rem / 1.375rem, weight 600, section headings.
- **Body:** 0.875rem / 1.3125rem, regular, operational content. Marketing copy is generally 15–19px.
- **Caption:** 0.75rem / 1.0625rem, semibold for labels, with sentence case in ordinary UI.
- **Serial:** 12px semibold Archivo at 92% width for quiet order, KOT and invoice identifiers. Identifiers carry a readable word prefix when needed.

`code` and `kbd` retain ui-monospace / Cascadia Mono / Consolas for actual code and keyboard notation. This semantic exception does not change the product typeface.

**The One Family Rule.** Use Archivo for marketing, controls, figures and document identifiers; render Nepali with Noto Sans Devanagari in the same stack.

## Layout

The shell has a 224px sidebar, a 64px collapsed rail and a 52px top bar. Below the desktop navigation breakpoint, a drawer provides navigation. Operational routes force the compact rail; kitchen offers an immersive full-screen mode. General pages use the 1440px page measure. Marketing uses a 1240px container, 20px phone gutters and 32px gutters from 640px, with 12-column desktop compositions.

POS dedicates the main area to menu search/categories and a docked order summary; phone ordering exposes an order drawer. Checkout keeps the document and payment workspace together at desktop widths, with the checkout first on smaller screens. Kitchen uses New, Preparing and Ready lanes from 768px, adding Served at 1280px; a three-button lane selector serves phones. Back-office tables scroll horizontally within their containers. Plan columns become three columns at 768px and stack on phones.

Shared controls are generally 32/40/48px high by size. The operational touch token is 44px; actual kitchen and POS actions often use larger controls. Do not infer that every legacy small control meets this target without testing. Primary desktop breakpoints follow Tailwind defaults: 640, 768, 1024, 1280 and 1536px.

## Elevation & Depth

Tonal layering and hairlines establish ordinary structure. Standard Card has a border and no broad shadow. Menus and overlays can rise; the marketing hero layers actual product screenshots with soft offset shadows.

**Shadow Vocabulary**

- `shadow-card`: `0 1px 0 var(--ny-shadow-1)`.
- `shadow-raised`: `0 1px 2px var(--ny-shadow-1), 0 4px 12px -6px var(--ny-shadow-2)`.
- `shadow-overlay`: `0 24px 48px -16px var(--ny-shadow-2), 0 2px 6px var(--ny-shadow-1)`.
- Hero main screenshot: `0 12px 40px -12px rgb(28 26 23 / 24%)`; supporting panels: `0 8px 24px -8px rgb(28 26 23 / 28%)`.

**The Working Surface Rule.** Separate work through alignment, tonal layers and hairlines; reserve substantial elevation for overlays and the product composition.

Motion is short and state-oriented: default transitions are 150ms with `cubic-bezier(0.16, 1, 0.3, 1)`, overlay rise 200ms, drawer slide 220ms and optional committed-state confirmation 280ms. Under reduced motion, entry/status/late-ticket animations are disabled, scrolling is immediate, and color/background/border/shadow feedback remains at 120ms. The landing product composition is static.

## Shapes

Controls use 4px, cards 6px and panels 8px radii. Existing Tailwind md/lg/xl names map to these values; 2xl is 10px. Badges are compact rectangles, not decorative seals. Full borders and tonal surfaces carry selection. Legacy `Stamp` is now a plain, unrotated status label; its name is compatibility, not an invitation to restore the old printed metaphor.

## Components

- **Buttons.** Compact, explicit actions. Primary uses vermilion and white; secondary uses surface, secondary text and a control border. Subtle uses accent tint; danger uses a red border and readable danger text. Sizes are 32/40/48px high, with a 4px radius. Hover/pressed change tone; pressed nudges 1px; keyboard focus gains a 2px accent ring. Disabled and loading controls refuse interaction and reduce opacity; loading exposes `aria-busy`.
- **Fields.** Label, control, then hint or error. Shared inputs/selects are 40px high, full width, with 12px horizontal padding, field surface and a control border. Hover strengthens the border; focus adds an accent border and an 18% accent ring. Invalid inputs use danger, and disabled controls use the quieter surface. Preserve label associations and error descriptions.
- **Navigation.** Quiet warm-neutral rail with a raised tonal active item, meaningful labels and role/entitlement visibility. Mobile navigation uses a drawer. Active states avoid decorative side stripes.
- **Cards and tables.** White or dark semantic working surfaces, 6px radius and hairline border. Card headers use 20px horizontal padding; dense ledgers share `.ny-table`, a quiet header row, tabular figures, aligned columns and a hover surface.
- **Segments and payment tiles.** Selected controls use `selected`/`on-selected`, adapting from charcoal/white to warm-paper/charcoal in dark mode. Labels describe the selected mode; radio or pressed state is exposed where implemented. Cash shortcuts distinguish replacement tender from added denominations. Digital and card workflows disclose manual recording and require receipt confirmation.
- **Menu tiles.** Bilingual names, price, availability and selected quantity are the content. A selected item uses an accent-tinted surface and count, with no photo requirement.
- **Kitchen tickets.** Table/order context, quantities, English and Nepali dish names, notes, a live timer and the next permitted action. Late tickets use an explicit late/timer treatment alongside the border. Phone lane buttons prevent the queue from burying Preparing and Ready work.
- **Status labels.** `Badge` is a 4px rectangle with a semantic tint and text. `Serial` is quiet tabular Archivo with a word prefix. `Stamp` has a single border and no tilt. Text carries state; icon-plus-word patterns remain required for floor status.
- **Dialogs.** Shared Modal uses native `<dialog>` for inert background, focus containment, Escape and focus restoration. Dialog content scrolls within the available viewport. Drawers and loading/error/empty states use the same semantic roles.
- **Product proof.** Real application screenshots remain legible enough to identify the station and workflow. The dominant POS panel, two smaller supporting product panels and sample-data caption form the landing composition. Photography supports restaurant context lower on the page. Do not fabricate operational state.

## Do's and Don'ts

### Do:
- **Do** use the shared semantic tokens so light and dark themes follow the same component roles.
- **Do** show the Nepali name beside the English name wherever that content exists.
- **Do** keep money, quantities and timers tabular, and take subscription prices from the database-backed catalogue.
- **Do** name operational states and pair them with meaningful icons where the status component supports them.
- **Do** use actual product screens and a plain demo-data caption when showing sample operations.
- **Do** provide visible keyboard focus, labeled inputs, clear errors and responsive operational actions.

### Don't:
- **Don’t** reintroduce banknote ornaments, guilloche, microprint, specimen stamps or rotated seals.
- **Don’t** replace the Modern Courtyard identity with corporate blue, purple gradients, gradient text or decorative glass.
- **Don’t** use a side stripe as the selection treatment; use the established complete border or tonal selected surface.
- **Don’t** use monospace as an operational costume; code and keyboard notation remain semantic exceptions.
- **Don’t** invent prices, integrations, customer claims, testimonials, certification or regulatory approval.
- **Don’t** turn compact operational screens into repetitive marketing cards or delay service with decorative motion.
