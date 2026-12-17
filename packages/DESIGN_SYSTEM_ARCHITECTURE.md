# FANNAN Design System Architecture

Status: Phase 6.0 architecture; no UI components implemented.

## Source of truth

The token values below are taken from `01_BRAND_GUIDELINES`. Tokens are shared data, not shared rendered components. `apps/web` maps them to CSS/Tailwind; `apps/mobile` maps them to React Native style objects. Neither application imports the other application's UI code.

## Brand and semantic tokens

| Token | Value | Use |
| --- | --- | --- |
| `brand.blue` | `#0F3D5E` | navigation, links, headings, identity |
| `brand.green` | `#6B8E23` | heritage, verified artist, category accents |
| `brand.orange` | `#E67E22` | primary actions, purchase, checkout |
| `brand.sandyBeige` | `#F5EFE4` | default page background |
| `brand.crimson` | `#8C1D40` | cultural/decorative accent |
| `brand.mint` | `#BDE5C8` | success and soft accent surfaces |
| `semantic.success` | `#2E7D32` | success |
| `semantic.warning` | `#F9A825` | pending/low inventory |
| `semantic.error` | `#D32F2F` | validation and failure |
| `semantic.info` | `#1976D2` | information |
| `text.primary` | `#1B1B1B` | primary text |
| `text.secondary` | `#5C5C5C` | supporting text |
| `surface.primary` | `#FFFFFF` | cards and surfaces |
| `border.default` | `#EAEAEA` | default borders |

Dark mode is future work, not Phase 6.0. The token model may reserve semantic aliases without shipping a dark palette.

## Typography

- Display/editorial: Noto Kufi Arabic + DM Sans.
- UI/body: Noto Sans Arabic + DM Sans.
- Fallbacks: Tahoma, Arial, sans-serif.
- Use real font weights; do not synthesize bold/italic.
- Arabic and Latin receive equal hierarchy. Set `lang` and direction at the locale boundary.

## Layout, spacing, and sizing

- Use the documented 4px precision grid and 8px composition grid; avoid arbitrary values.
- Core spacing tokens: 4, 8, 16, 24, 32, 48, 64, 80px.
- Mobile page gutter: 16px; tablet/desktop standard gutter: 24px; large desktop: 64px.
- Touch controls default to at least 44px; web may use the documented 40px desktop button where touch is not primary.
- Radius and elevation must map to named tokens from the brand sizing/elevation documents; platform adapters may implement them differently.

## Responsive tokens

Use mobile-first behavior. Mandatory QA widths are 320, 375, 390, 480, tablet, 1280, 1440, 1536, and 1920px. Use the documented 4/8/12-column grids and capped containers; do not create separate markup solely to change columns.

## Accessibility

Tokens must support WCAG AA contrast, visible focus rings, non-color status, 44px touch targets where practical, reduced motion, dynamic text, 320px reflow, 400% zoom on web, and Arabic bidi correctness. Artwork remains the visual focus; decorative color never carries the only meaning.

## Consumption boundary

`packages/design-tokens` is planned as a dependency-free TypeScript token source with platform-neutral names and generated adapters later. Web owns CSS variables/Tailwind mapping. Mobile owns React Native mappings. No universal component library, styling runtime, or cross-platform rendered component is planned.
