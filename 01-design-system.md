# Spotify Web Player (`open.spotify.com`) — Design System & UI Specification

> **Inspection Source:** Live headless Chromium inspection of `https://open.spotify.com` (1440×900 default viewport + 375/768/1024/1280/1920 responsive captures) and direct extraction from production CSS bundles (`web-player.3c8775f0.css`, `dwp-now-playing-bar.2ed6a883.css`, `dwp-top-bar.a3f2bc23.css`, `xpui-routes-your-library-x.edbeb5d9.css`, `dwp-home-chips-row.9af07dc5.css`, `xpui-root-dialogs.1e282fdd.css`, and inline `_goober` styles).
>
> **Note on Observed vs. Inferred:** All pixel measurements, CSS custom properties, class behaviors, font-face URLs, keyframes, and DOM roles in this specification were directly observed in the live DOM, computed styles, or production CSS bundles. Because the browser session was unauthenticated (logged-out preview mode), the bottom bar rendered the `Preview of Spotify` banner in the live DOM while the full authenticated player controls were verified directly in `dwp-now-playing-bar.2ed6a883.css` and pre-hydrated `data-testid` markers.

---

## 1. Layout Architecture

### 1.1 Application Shell CSS Grid

The entire Spotify Web Player uses a full-viewport (`1440×900`) CSS Grid shell inside `#main > div[data-testid="root"]` (`.Root.global-nav.centered-layout` → `.PbMBx95owTmQYYdfnp3j`):

```css
.Root__grid-shell { /* .PbMBx95owTmQYYdfnp3j */
  display: grid;
  position: relative;
  width: 100vw;
  height: 100vh;
  padding: 8px;
  gap: 8px; /* --panel-gap */
  background-color: #000000; /* rgb(0, 0, 0) */
  grid-template-areas:
    "top-banner      top-banner      top-banner"
    "global-nav      global-nav      global-nav"
    "left-sidebar    main-view       right-sidebar"
    "now-playing-bar now-playing-bar now-playing-bar";
  /* Observed at 1440x900: */
  grid-template-columns: 420px 956px 32px; /* Also observed at 331px 1045px 32px when sidebar narrower */
  grid-template-rows: 0px 40px 754px 66px;  /* 66px logged-out banner; 72px authenticated player */
}
```

#### Shell Regions & Z-Index Layering

| Grid Area | Element / Selector | Dimensions (`1440×900`) | Background | Radius | Z-Index Token / Value |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `top-banner` | `div` | `1424 × 0px` | Transparent (collapses when no promo) | `0px` | — |
| `global-nav` | `div#global-nav-bar` (`data-testid="global-nav-bar"`) | `1440 × 64px` (`grid-area: top-banner / 1 / global-nav / -1`, `margin: -8px`, `padding: 8px`) | `#000000` | `0px` | `1` (`--top-bar-z-index`) |
| `left-sidebar` | `nav` / `#Desktop_LeftSidebar_Id` | `331–420px × 754px` (default expanded `420px` at ≥1280px, `320px` at ≤1024px) | `#121212` (`--background-base`) | `8px` | `4` (`--left-sidebar-grid-area-z-index`) |
| `main-view` | `div.main-view-container` | `956–1045px × 754px` (`flex: 1; min-height: 0; timeline-scope: --main-view-scroll`) | `#121212` (`--background-base`) | `8px` | `auto` (internal topbar `z-index: 1`) |
| `right-sidebar` | Right panel stub / `<` toggle rail | `32 × 754px` (collapsed stub); expands when panel toggled | `#121212` / `#000000` | `8px` | `auto` |
| `now-playing-bar` | `aside[data-testid="now-playing-bar"]` | `1424 × 66px` (logged-out banner) / `--now-playing-bar-height: 72px` (player) | Gradient banner or `#000000` / `#181818` | `8px` (Windows) / `16px` (macOS) | `6` (`calc(--above-everything-except-now-playing-bar-z-index + 1)`) |
| `lyrics-cinema` | `.Root__lyrics-cinema` (hidden until active) | `grid-area: 1 / left-sidebar-end / now-playing-bar-start / -1` | `#121212` | `8px` | `4` |
| Global Overlays | `ReactModalPortal` / Tippy / Notistack | Fixed overlay | Backdrop `#000000b3` | — | Dialog `1050`, Popover `1060`, Toast `1400`, Tooltip/SkipLink `9999` |

### 1.2 Internal Container Architecture

1. **Global Top Bar (`#global-nav-bar`)**:
   - `display: flex; flex-direction: row; align-items: center; height: 64px; padding: 8px; margin: -8px;`
   - Left slot (`72×72px` wrapper): Spotify Brand Logo (`32×32px` SVG, `20px` margin).
   - Center-left slot (`flex-direction: row`): Home circular button (`48×48px`) + Search Input Pill (`474×48px`).
   - Right slot: Marketing/Utility links (`Premium`, `Support`, `Download`), vertical `1px` hairline divider, `Install App` link with circle-arrow icon, `Sign up` tertiary button, `Log in` primary white pill (`108×48px`).
2. **Left Sidebar ("Your Library")**:
   - `display: flex; flex-direction: column;` inside `#121212` (`8px` border-radius panel).
   - Header (`60px` height): `"Your Library"` title + `+ Create` pill/icon button.
   - Scrollable body: Empty-state promo cards (`#1f1f1f`, `8px` radius, `16px 20px` padding, `20px` gap) or library item list when signed in.
   - Pinned footer: Legal links grid + `"Cookies"` bold link + `"English"` language selector pill (`border: 1px solid #7c7c7c`).
3. **Main Content Area (`.main-view-container`)**:
   - Uses `OverlayScrollbars` (`.os-theme-spotify`) for custom overlay scrollbars (`z-index: 2`, `top: 4px; bottom: 4px`) and CSS `scroll-timeline: --main-view-scroll block`.
   - Inside scroll viewport:
     - **Sticky/Floating View Top Bar (`.U8I4CSr5IjY1c7hIbTW1`)**: `height: 64px; position: absolute; z-index: 1; pointer-events: none` (children `auto`), background `.dtiw0OaK6989RIhzPa0d` with `border-top-left-radius: 8px; border-top-right-radius: 8px` that cross-fades opacity/background-color (`transition: background-color .25s, opacity .4s ease-out`) as the page scrolls.
     - **Home Shelves**: Vertical stack of horizontal carousels (`[data-testid="component-shelf"]`), each containing a header (`h2` + `Show all`) and horizontal `carousel-scroller`.
     - **Entity Views (Playlist / Album / Artist / Genre)**: Fluid hero header (`--fluid-height: clamp(186px, ..., 336px)` or `min(30vh, var(--fluid-height))`), followed by `action-bar-row`, followed by `role="grid"` tracklist.

### 1.3 Responsive Breakpoints & Measured Grid Proportions

#### Measured Root Grid Across Viewports

| Viewport Width | `grid-template-columns` (`left-sidebar`, `main-view`, `right-sidebar`) | `grid-template-rows` | `gap` / `padding` | Notable Visual Changes |
| :--- | :--- | :--- | :--- | :--- |
| **`375px`** (Mobile) | `320px 416px 32px` (overflows horizontally if forced into desktop shell; mobile web collapses topbar text links) | `0px 40px 736px 84px` | `8px` / `8px` | Search input collapses to `48×48px` circular icon button; top-bar links (`Premium`/`Support`/`Download`) hidden; `+ Create` label collapses to `+` icon (`32×32px`); bottom banner wraps to `84px`. |
| **`768px`** (Tablet) | `320px 416px 32px` | `0px 40px 734px 86px` | `8px` / `8px` | Sidebar narrows to `320px`; search collapses to icon button (`48×48px`); `Premium/Support/Download` hidden; `Install App`, `Sign up`, `Log in` remain visible. |
| **`1024px`** (Small Desktop) | `320px 640px 32px` | `0px 40px 754px 66px` | `8px` / `8px` | Full search pill restores; `Premium/Support/Download` visible; single-line bottom banner (`66px`). |
| **`1280px`** (Laptop) | `420px 796px 32px` | `0px 40px 754px 66px` | `8px` / `8px` | Left sidebar expands to `420px` default; main view `796px`. |
| **`1440px`** (Standard Desktop) | `420px 956px 32px` (or `331px 1045px 32px`) | `0px 40px 754px 66px` | `8px` / `8px` | 5 full cards visible per shelf (`196px` wide each) + peek of 6th card. |
| **`1920px`** (Large Desktop) | `420px 1436px 32px` | `0px 40px 754px 66px` | `8px` / `8px` | Main view expands to `1436px`; shelf displays 7+ cards horizontally. |

#### Production CSS `@media` Breakpoints Observed
From `web-player.3c8775f0.css` and module stylesheets:
- **Width breakpoints:** `<= 479px`, `>= 480px`, `<= 500px`, `<= 530px`, `<= 550px`, `>= 550px`, `<= 599.95px`, `>= 600px`, `>= 615px`, `<= 767px`, `>= 768px`, `>= 890px`, `<= 896px`, `>= 897px and <= 1023px`, `<= 991px`, `>= 992px`, `>= 1024px`, `<= 1100px`, `>= 1199px`, `>= 1200px`, `<= 1279px`, `>= 1280px`.
- **Example grid column counts (Library/Browse grids):** 4 columns default → 2 columns at `(width <= 991px)` → 1 column at `(width <= 767px)`.
- **Navigation forward/back buttons:** `.wnR8b3fuGl21wj7fOfSQ` hidden below `1024px`, `display: inline-flex` at `@media (width >= 1024px)`.
- **Capability media queries:** `(pointer: coarse)`, `(pointer: fine)`, `(hover: hover)`, `(hover: none)`, `(prefers-reduced-motion: reduce / no-preference)`, `(prefers-contrast: more)`, `(color < 8)`, `(color < 9)`.

---

## 2. Design System (Spotify Encore)

Spotify's web player runs on the **Encore Design System** (`.encore-dark-theme`, `.encore-*-set`, `.e-101111-*` component classes). Colors are driven by semantic CSS custom properties that automatically re-theme child components when wrapped in a color-set class.

### 2.1 Color System & Semantic Token Sets

#### Base Dark Theme (`.encore-dark-theme` / `@layer encore`)

| Token | Hex / Value | Usage |
| :--- | :--- | :--- |
| `--background-base` | `#121212` | Primary panel background (sidebar, main view, cards container) |
| `--background-highlight` | `#1f1f1f` | Card hover surface, search input idle fill, home button fill |
| `--background-press` | `#000000` (`#000`) | Outer shell canvas, active press background |
| `--background-elevated-base` | `#1f1f1f` | Elevated cards (sidebar promo cards, tooltips/popovers) |
| `--background-elevated-highlight` | `#2a2a2a` | Elevated hover / focused search input (`rgb(42, 42, 42)`) |
| `--background-elevated-press` | `#191919` | Elevated active/pressed state |
| `--background-tinted-base` | `#ffffff1a` (`rgba(255,255,255,0.10)`) | Secondary pills, chips, tracklist row hover, progress track |
| `--background-tinted-highlight` | `#ffffff24` (`rgba(255,255,255,0.14)`) | Tinted button/chip hover |
| `--background-tinted-press` | `#ffffff36` (`rgba(255,255,255,0.21)`) | Tinted button/chip active press |
| `--text-base` | `#ffffff` (`#fff`) | Primary text, headings, active nav/links |
| `--text-subdued` | `#b3b3b3` | Secondary metadata, artist names, inactive nav links, placeholders |
| `--text-bright-accent` | `#1ed760` | Spotify green accent text |
| `--text-negative` | `#f3727f` | Validation/error text |
| `--text-warning` | `#ffa42b` | Warning text |
| `--text-positive` | `#1ed760` | Success text |
| `--text-announcement` | `#539df5` | Informational announcement text |
| `--essential-base` | `#ffffff` (`#fff`) | Primary borders, icons, focus rings |
| `--essential-subdued` | `#7c7c7c` | Outlined button borders (`Follow`, `English`, `Download app`) |
| `--essential-bright-accent` | `#1ed760` | Primary Play button fill, active toggle accent |
| `--essential-negative` | `#ed2c3f` | Error border/icon |
| `--essential-warning` | `#ffa42b` | Warning icon |
| `--essential-positive` | `#1ed760` | Positive/saved icon |
| `--essential-announcement` | `#1278f2` | Announcement badge/icon |
| `--decorative-base` | `#ffffff` (`#fff`) | Decorative dividers/accents |
| `--decorative-subdued` | `#292929` | Hairline borders, chip borders, inactive dividers |

#### Hardcoded / Module-Specific Accent & Surface Colors Observed

| Color | Hex / Value | Where Used |
| :--- | :--- | :--- |
| Spotify Brand Green (Active Toggle) | `#1db954` | Active shuffle/repeat/heart toggle icon & 4px indicator dot (`dwp-now-playing-bar`) |
| Spotify Bright Green (Hover / CTA) | `#1ed760` / `#3be477` (hover) / `#1abc54` (press) | Green circular Play button, `Sign up free` modal CTA (`.encore-bright-accent-set`) |
| Context Menu / Modal Surface | `#282828` (`rgb(40, 40, 40)`) | Context menus, tooltips (`.BZtenCo63gr6Pz1mZxrC`), modals |
| Snackbar Surface | `#313131` | Notistack toast (`#43a047` success, `#d32f2f` error, `#ff9800` warning, `#2196f3` info) |
| Focus Outline (Native/Tabindex) | `#3673d4` | `[tabindex="-1"]:focus-visible` fallback outline (`5px auto #3673d4`) |
| Preview Banner Gradient | `linear-gradient(90deg, #af2896, #509bf5)` | Logged-out bottom preview bar |
| Now-Playing Bar Fallback Bg | `#181818` | `--npb-shared-background` fallback |

#### Encore Semantic Color Sets (Child Scopes)

- **`.encore-bright-accent-set`** (Green Play / Primary CTA):
  - `--background-base: #1ed760`, `--background-highlight: #3be477`, `--background-press: #1abc54`, `--text-base: #000`, `--essential-base: #000`, `--decorative-subdued: #1abc54`
- **`.encore-inverted-light-set`** (White Pill CTAs: `Log in`, `Create playlist`, `Sign up free` banner):
  - `--background-base: #fff`, `--background-highlight: #f0f0f0`, `--background-press: #c7c7c7`, `--text-base: #000`, `--text-subdued: #5a5a5a`, `--essential-bright-accent: #169f47`
- **`.encore-negative-set`**:
  - `--background-base: #e91429`, `--background-highlight: #d81326`, `--background-press: #a60e1d`, `--text-base: #fff`
- **`.encore-warning-set`** / **`.encore-warning-subdued-set`**:
  - Solid: `--background-base: #ffa42b`, `--background-highlight: #ffb656`, `--background-press: #e80`, `--text-base: #000`
  - Subdued: `--background-base: #491e00`, `--background-highlight: #582400`, `--text-base: #ffd97e`
- **`.encore-positive-subdued-set`**:
  - `--background-base: #073116`, `--background-highlight: #093c1b`, `--text-base: #96f0b6`

---

### 2.2 Typography System

#### Font Stacks & `@font-face` Assets (`https://encore.scdn.co/fonts/`)

| Stack Token | Font Stack Definition | Weights Loaded (`.woff2`, `font-display: swap`) |
| :--- | :--- | :--- |
| `--encore-body-font-stack` | `SpotifyMixUI, SpotifyMixUI-Arab, SpotifyMixUI-Cyrl, SpotifyMixUI-Grek, SpotifyMixUI-Hebr, SpotifyMixUI-Thai, DevanagariFallback, "Helvetica Neue", helvetica, arial, ..., sans-serif` | `400` (`SpotifyMixUI-Regular-*.woff2`), `700` (`SpotifyMixUI-Bold-*.woff2`) |
| `--encore-title-font-stack` | `SpotifyMixUITitle, SpotifyMixUITitle-Arab, SpotifyMixUITitle-Cyrl, SpotifyMixUITitle-Grek, SpotifyMixUITitle-Hebr, SpotifyMixUITitle-Thai, DevanagariFallback, sans-serif` | `700` (`SpotifyMixUITitle-Bold-*.woff2`), `800` (`SpotifyMixUITitle-Extrabold-*.woff2`) |
| `--encore-variable-font-stack` | `SpotifyMixUITitleVariable, ...` | Variable weight `100 1000` (`SpotifyMixUITitleVariable-*.woff2`) |
| `--encore-bodyMono-font-stack` | `SpotifyMixMono, ...` | `400` (`SpotifyMixMono-Regular-*.woff2`) |
| Regional Fallbacks | `CircularSp-Deva`, `CircularSp-Grek`, `CircularSp-Arab`, `CircularSp-Cyrl`, `CircularSp-Hebr`, `DevanagariFallback` | `400`, `700`, `800` |

#### Encore Type Scale Tokens & Classes

| Token / Class | Default Size | `.encore-medium-devices-theme` | Weight | Font Stack / Notes |
| :--- | :--- | :--- | :--- | :--- |
| `--encore-text-size-smaller-3` | `.5625rem` (`9px`) | `.625rem` (`10px`) | `400` | Micro legal / badge labels |
| `--encore-text-size-smaller-2` (`.encore-text-marginal-small`) | `.6875rem` (`11px`) | `.75rem` (`12px`) | `400` / `700` | Footer legal links (`11px`), metadata |
| `--encore-text-size-smaller` (`.encore-text-body-small`) | `.8125rem` (`13px`) | `.875rem` (`14px`) | `400` / `700` | Card subtitles, tracklist artist (`14px` computed), `Sign up` (`14px`, `700`), `Show all` (`14px`, `700`) |
| `--encore-text-size-base` (`.encore-text-body-medium`) | `1rem` (`16px`) | `1rem` (`16px`) | `400` / `700` | Body copy, search input (`16px`), `Log in` button (`16px`, `700`), card titles (`16px`, `700`), track titles (`16px`), sidebar `"Your Library"` (`16px`, `700`) |
| `--encore-text-size-large` (`.encore-text-title-extra-small`) | `1.125rem` (`18px`) | `1.25rem` (`20px`) | `700` | Compact card/dialog titles |
| `--encore-text-size-larger` (`.encore-text-title-small`) | `1.25rem` (`20px`) | `1.5rem` (`24px`) | `700` | Section shelf headings (`"Trending songs"`, `"Popular artists"`, `24px`, `700`) |
| `--encore-text-size-larger-2` (`.encore-text-title-medium`) | `1.5rem` (`24px`) | `2rem` (`32px`) | `700` | Modal headlines (`24px`–`32px`, `letter-spacing: -0.4px`) |
| `--encore-text-size-larger-3` (`.encore-text-title-large`) | `2rem` (`32px`) | `3rem` (`48px`) | `700`–`800` | Medium entity headers |
| `--encore-text-size-larger-4` (`.encore-text-headline-medium`) | `2.5rem` (`40px`) | `4rem` (`64px`) | `800` | Large entity headers |
| `--encore-text-size-larger-5` (`.encore-text-headline-large`) | `3rem` (`48px`) | `6rem` (`96px`) | `800` | Playlist (`Today's Top Hits`), Album (`Global Warming`), Artist (`Taylor Swift`) `<h1>` measured at **`96px`**, `font-weight: 800`, `text-wrap: balance`, `SpotifyMixUITitle` |
| `.encore-text-body-medium-mono` / `small-mono` | `16px` / `13px` | `16px` / `14px` | `400` | Timestamps, tabular numeric counters (`font-feature-settings: "tnum"` on char counters) |

---

### 2.3 Spacing, Sizing, Radii & Elevation Tokens

#### Spacing Scale (`--encore-spacing-*`)

| Token | Value | Primary Usage |
| :--- | :--- | :--- |
| `--encore-spacing-tighter-5` | `2px` | Small tag inline padding, micro offsets |
| `--encore-spacing-tighter-4` | `4px` | Button vertical block padding, chip padding, tag padding, icon-link gap |
| `--encore-spacing-tighter-3` | `6px` | Chip horizontal padding (`6px`–`12px`), large tag padding |
| `--encore-spacing-tighter-2` | `8px` | Shell grid `gap: 8px`, outer padding `8px`, button icon-text `gap: 8px`, card row-gap `8px` |
| `--encore-spacing-tighter` | `12px` | Card internal padding `12px`, search input vertical padding `12px`, context menu item left padding `12px` |
| `--encore-spacing-base` | `16px` | Small button inline padding `16px`, tracklist row inline padding `0 16px`, tracklist column gap `16px`, modal/tooltip padding `16px` |
| `--encore-spacing-looser` | `20px` | Medium button inline padding `20px`, logo margin `20px`, sidebar promo card internal gap `20px` |
| `--encore-spacing-looser-2` | `24px` | Large button inline padding `24px`, section/layout margin `24px` (`--encore-layout-margin-looser`) |
| `--encore-spacing-looser-3` | `32px` | Modal padding (`32px`), section bottom spacing (`32px`) |
| `--encore-spacing-looser-4` | `40px` | Main view footer top padding (`40px`) |
| `--encore-spacing-looser-5` | `48px` | Large control spacing |
| `--encore-spacing-looser-6` | `64px` | Desktop large modal padding (`64px`) |

#### Control Sizes & Corner Radii

- **Control Heights (`--encore-control-size-*`):**
  - `smaller`: **`32px`** (Chips, small pills `Follow`, `English`, `Sign up`, `Shuffle`, `Save`, `More`, Volume mute button)
  - `base`: **`48px`** (Global nav `Home` button, `Search` input, `Log in` CTA, Card hover Play button)
  - `larger`: **`56px`** (Entity Hero primary Play button, Tracklist row height)
- **Corner Radii (`--encore-corner-radius-*`):**
  - `smaller`: **`2px`** (Micro badges)
  - `base`: **`4px`** (Tracklist row hover, tracklist `40×40` cover art, album `232×232` cover art, Explicit `E` badge, tooltips, snackbars, volume popover)
  - `larger`: **`6px`** (Home cards & `172×172` card cover art, progress bar `6px` block-size)
  - `larger-2`: **`8px`** (Main layout panels, sidebar promo cards, context menus, dialogs/modals, Windows preview banner)
  - `larger-3`: **`16px`** (macOS preview banner)
  - `--encore-border-radius-rounded`: **`9999px`** / `50%` (All pill buttons, chips, circular Play/Home buttons, artist avatars)
- **Border Widths:** `hairline: 1px`, `thin: 2px`, `thick: 4px`, `thicker: 8px`, `focus: 2px`.
- **Elevation / Shadows:**
  - `--encore-overlay-box-shadow`: `0 4px 12px 0 rgba(0, 0, 0, 0.3)` (floating buttons, card Play button)
  - `--encore-overlay-drop-shadow`: `0 4px 6px rgba(0, 0, 0, 0.3)`
  - Tooltip shadow: `0 16px 24px rgba(0, 0, 0, 0.3), 0 6px 8px rgba(0, 0, 0, 0.2)`
  - Activation Tippy shadow: `0 4px 40px rgba(0, 0, 0, 0.3)`
  - Entity Hero Cover shadow: `0 4px 60px rgba(0, 0, 0, 0.5)`
  - Snackbar shadow: `0px 3px 5px -1px rgba(0,0,0,0.2), 0px 6px 10px 0px rgba(0,0,0,0.14), 0px 1px 18px 0px rgba(0,0,0,0.12)`

---

## 3. Component Inventory (Figma-to-Code Handoff)

### 3.1 Global Navigation Bar (`[data-testid="global-nav-bar"]`)

- **Container:** `width: 100%`, `height: 64px`, `bg: #000000`, `padding: 8px`, `margin: -8px`, `display: flex; justify-content: space-between; align-items: center`.
- **Spotify Logo:** `32×32px` SVG (`role="img"`, `aria-label="Spotify"`), `20px` margin inside `72×72px` wrapper.
- **Home Button (`[data-testid="home-button"]`):**
  - `48×48px`, `border-radius: 50%`, `padding: 12px`, `margin-left: 8px`
  - Default: `bg: #1f1f1f`, icon `#ffffff` (active home route) or `#b3b3b3`
  - Hover: `bg: #2a2a2a`, `transform: scale(1.04)` (`transition: background-color 0.2s ease-in-out, color 0.2s ease-in-out`)
- **Search Bar (`[data-testid="search-input"]`):**
  - `width: 474px` (responsive shrink, collapses to `48×48px` circular button at `<= 768px`), `height: 48px`, `border-radius: 500px`, `padding: 12px 96px 12px 48px`
  - Left icon: `24×24px` magnifying glass (`#b3b3b3` idle, `#ffffff` on hover/focus)
  - Right slot: Vertical `1px` separator (`#7c7c7c` / `#ffffff36`) + `Browse` icon button (`24×24px`, `border-radius: 9999px`) + `Clear search field` (`×`) button when text entered
  - **States:**
    - **Default:** `bg: #1f1f1f`, `color: #fff`, placeholder `"What do you want to play?"` (`#b3b3b3`), `box-shadow: none`
    - **Hover:** `bg: #2a2a2a`, `box-shadow: inset 0 0 0 1px rgba(255,255,255,0.2)`
    - **Focused / Active:** `bg: #2a2a2a` (`rgb(42, 42, 42)`), `box-shadow: inset 0 0 0 2px #ffffff`, `transition: box-shadow 0.22s ease-in, background 0.22s ease-in, color 0.22s ease-in`
- **Right Auth & Links Cluster:**
  - Nav Links (`Premium`, `Support`, `Download`): `14px–16px` bold `#b3b3b3` → hover `#ffffff` + `scale(1.04)`.
  - `Install App`: `14px` bold `#b3b3b3` with `16×16px` download-circle SVG.
  - `Sign up` (`[data-testid="signup-button"]`): `height: 32px`, `padding: 4px 16px 4px 8px`, `bg: transparent`, `color: #b3b3b3`, `14px` bold.
  - `Log in` (`[data-testid="login-button"]`): `.encore-inverted-light-set`, `108×48px`, `border-radius: 9999px`, `bg: #ffffff`, `color: #000000`, `16px` bold. Hover: `bg: #f0f0f0`, `scale(1.04)`.

### 3.2 Left Sidebar (`#Desktop_LeftSidebar_Id`)

- **Container:** `width: 320px–420px` (resizable drag handle on right border), `bg: #121212`, `border-radius: 8px`, `flex-direction: column`.
- **Header (`60px` height):** `"Your Library"` (`<h1>`, `16px`, `700`) + `+ Create` button (`height: 32px`, `bg: #1f1f1f` / `#ffffff1a`, `border-radius: 9999px`, `14px` bold). Clicking opens a floating menu popover (`Playlist`, `Blend`, `Folder` rows with `48×48px` circular `#2a2a2a` icon containers, bold title, `#b3b3b3` subtitle).
- **Empty-State Promo Cards:** `bg: #1f1f1f`, `border-radius: 8px`, `padding: 16px 20px`, `margin: 8px 0`, `gap: 20px`. Contains `16px` bold title + `14px` subtitle + inverted white pill CTA (`height: 32px`, `padding: 4px 16px`, `bg: #fff`, `color: #000`, `14px` bold).
- **Footer:** Small legal links (`11px`, `#b3b3b3`, `400`), `"Cookies"` (`12px`, `#fff`, `700`), and `"English"` globe pill (`height: 32px`, `padding: 3px 15px`, `border: 1px solid #7c7c7c`, `border-radius: 9999px`, hover `border-color: #fff; scale(1.04)`).

### 3.3 Buttons (Encore Variants & States)

| Variant | Class / Attribute | Dimensions | Default | Hover | Active / Press | Disabled |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **Primary (Light Inverted)** | `.e-101111-button--primary` in `.encore-inverted-light-set` | `min-h: 48px` (`base`), `32px` (`small`), `56px` (`large`); `radius: 9999px` | `bg: #ffffff`, `color: #000000` | `bg: #f0f0f0`, `scale(1.04)`, `50ms` | `bg: #c7c7c7`, `scale(1)` | `opacity: 0.3`, `cursor: not-allowed` |
| **Primary (Green Accent)** | `.encore-bright-accent-set` (Play / Sign up free) | `48×48px` (card), `56×56px` (hero), `48px` tall (CTA) | `bg: #1ed760`, `color: #000000` | `bg: #3be477`, `scale(1.04)` | `bg: #1abc54`, `scale(1)` | `opacity: 0.3` |
| **Secondary (Tinted)** | `.e-101111-button--secondary` | `32px` / `48px` | `bg: #ffffff1a`, `color: #ffffff` | `bg: #ffffff24` | `bg: #ffffff36`, `opacity: 0.7` | `bg: #ffffff1a`, `opacity: 0.3` |
| **Secondary Bordered (`Follow`, `Download app`)** | `.e-101111-button--secondary-bordered` | `height: 32px` (`Follow`), `padding: 4px 16px`, `radius: 9999px` | `bg: transparent`, `outline: 1px solid #7c7c7c`, `color: #ffffff`, `14px/700` | `outline-color: #ffffff`, `scale(1.04)` | `bg: #ffffff36` | `outline-color: #7c7c7c`, `opacity: 0.3` |
| **Tertiary (Icon / Text)** | `.e-101111-button--tertiary` | `padding: 12px/16px/24px` (or `0` icon-only) | `bg: transparent`, `color: #b3b3b3` | `color: #ffffff`, `bg: #ffffff1a` (unless `--no-interactive-background`) | `bg: #ffffff36`, `opacity: 0.7` | `opacity: 0.3` |
| **Loading State (All Buttons)** | `.e-101111-button--loading` | Preserves button size | Children `opacity: 0` (`200ms`); spinner `.e-101111-button__progress-circle` `opacity: 1` (`100ms` delay) | — | — | Non-interactive |

### 3.4 Cards (Entity, Artist, Category, Top Result)

1. **Standard Entity Card (Song / Album / Playlist / Podcast)** (`[data-encore-id="card"]`, `.e-101111-card`):
   - **Outer Box:** `width: 196px`, `height: 251px`, `padding: 12px`, `border-radius: 6px`, `row-gap: 8px`, `display: inline-flex; flex-direction: column`.
   - **Cover Art:** `172×172px`, `border-radius: 6px`, `aspect-ratio: 1/1`, `object-fit: cover`, dynamic extracted fallback bg while loading (`rgb(33, 133, 113)` observed).
   - **Title:** `16px`, `font-weight: 700` / `500`, `color: #ffffff`, 1–2 line clamp, underline on direct link hover.
   - **Subtitle:** `14px`, `font-weight: 400`, `color: #b3b3b3`, 2-line clamp (`-webkit-line-clamp: 2`).
   - **Hover State:** Card background transitions to `#1f1f1f`; floating **`48×48px`** `#1ed760` circular Play button (`box-shadow: 0 8px 8px rgba(0,0,0,0.3)`) transitions `opacity: 0 → 1` and `translateY(8px) → translateY(0)` in the bottom-right corner (`8px` inset from image corner).
2. **Artist Card**:
   - Identical `196×251px` card container and `12px` padding, except cover image uses `border-radius: 50%` (circular `172×172px`) with `0 8px 24px rgba(0,0,0,0.5)` drop shadow; subtitle reads `"Artist"`.
3. **Search Browse Category Card** (e.g., `Music`, `Podcasts`, `Audiobooks`):
   - Full-bleed solid vibrant color tile (`#dc148c`, `#006450`, `#1e3264`, `#8400e7`, `#608108`, `#e8115b`, `#b06239`), `border-radius: 8px`, `overflow: hidden`, `padding: 16px`.
   - Title: `24px`, `700`, `#ffffff`, top-left.
   - Artwork: `~100×100px` square cover anchored bottom-right, rotated `25deg` (`transform: rotate(25deg) translate(18%, -2%)`), `box-shadow: 0 2px 4px rgba(0,0,0,0.2)`.
4. **Search Top Result Card** (`[data-testid="top-result-card"]`):
   - `padding: 20px`, `border-radius: 8px`, `bg: #181818` → hover `#282828` (`#1f1f1f`), `92×92px` avatar/cover (`50%` for artist, `4px` for track/album), `32px` bold title, `"Artist"` chip/label, floating `48×48px` `#1ed760` Play button on hover.

### 3.5 Chips / Filter Pills (`[data-encore-id="chip"]`, `.e-101111-chip`)

Used on Search Results (`All`, `Songs`, `Playlists`, `Artists`, `Albums`, `Podcasts & Shows`, `Profiles`, `Audiobooks`, `Genres & Moods`) and Home/Library filters:
- **Dimensions:** `min-height: 32px` (`--encore-control-size-smaller`), `padding: 4px 12px`, `border-radius: 9999px`, `gap: 8px` between chips (`margin-inline-end: 8px`).
- **States:**
  - **Unselected:** `bg: #ffffff1a` (`--background-tinted-base`), `color: #ffffff`, `14px` regular/medium. Hover: `bg: #ffffff24`.
  - **Selected (`aria-checked="true"`):** Inverted light chip (`bg: #ffffff`, `color: #000000`).
  - **Scroll Overflow:** `.e-101111-chip-group` renders `48px` horizontal gradient fade masks on overflow edges.

### 3.6 Entity Hero Headers & Tracklist Table (`Playlist`, `Album`, `Artist`, `Genre`)

- **Entity Hero Header:**
  - Height: Fluid `clamp(186px, ..., 336px)` / `min(30vh, var(--fluid-height))` (`360px` observed on Playlist).
  - Background: Dynamic color extracted from cover art (e.g., red `#9c1a15` gradient to `#121212` on *Global Warming*, full-bleed banner photo on *Today's Top Hits* and *Taylor Swift*) with subtle noise overlay when `(color < 8)`.
  - Album/Playlist Cover: `232×232px` (scales down at narrower widths), `border-radius: 4px`, `box-shadow: 0 4px 60px rgba(0, 0, 0, 0.5)`.
  - Title `<h1>`: `font-size: 96px` (`--encore-text-size-larger-5` at medium/desktop), `font-weight: 800`, `SpotifyMixUITitle`, `color: #ffffff`.
- **Action Bar (`[data-testid="action-bar-row"]`):**
  - `Play` button: `56×56px`, `#1ed760`, `border-radius: 9999px`.
  - `Shuffle`: `32×32px` icon button (`#b3b3b3`, active `#1db954` + `4px` dot).
  - `Save to Your Library` (`+` circle): `32×32px` icon button.
  - `More options` (`•••`): `32×32px` icon button.
  - `Follow` (Artist page): `height: 32px`, `padding: 4px 16px`, `border: 1px solid #7c7c7c`, `border-radius: 9999px`, `14px` bold.
  - View Switcher (`List ≡`): `63×32px`, `border-radius: 4px`, `color: rgba(255,255,255,0.7)`.
- **Tracklist Grid (`role="grid"`, `[data-testid="tracklist-row"]`):**
  - **Columns (Playlist):** `grid-template-columns: [index] 16px [first] 380.5px [var1] 190.25px [var2] 190.25px [last] 120px` (4fr / 2fr / 2fr / 120px flexible tracks; Album drops `var1`/`var2` to `[index] 16px [first] 1fr [last] 120px`).
  - **Row Metrics:** `height: 56px`, `padding: 0 16px`, `column-gap: 16px`, `border-radius: 4px`.
  - **Cover Thumbnail:** `40×40px`, `border-radius: 4px`.
  - **Explicit Badge (`E`):** `16×16px`, `bg: rgba(255,255,255,0.1)` (or `#ffffff99` subdued grey fill with `#121212` text on some views), `color: #ffffff`, `font-size: 12px`, `border-radius: 4px`, centered inline before artist name.
  - **Row Hover State:**
    - Row background: `rgba(255, 255, 255, 0.1)` (`#ffffff1a`), `border-radius: 4px`.
    - Index number (`1`) replaced by `16×16px` white Play triangle (`▶`).
    - Artist names brighten `#b3b3b3` → `#ffffff`.
    - Hidden action buttons (`Add to Liked Songs` `16×32px` and `More options •••` `16×32px`) become `opacity: 1`.

### 3.7 Now-Playing Bar & Logged-Out Preview Banner (`[data-testid="now-playing-bar"]`)

#### Variant A: Logged-Out Preview Banner (`.zrCkr7Ug6ca1d1eQSsQt`)
- `width: 100%`, `height: 66px` (desktop), `padding-block: 11px 7px`, `padding-inline: 15px 24px`, `gap: 24px`, `display: flex; justify-content: space-between; align-items: center`
- Background: `linear-gradient(90deg, #af2896, #509bf5)`
- Border-radius: `8px` (`--encore-corner-radius-larger-2` on Windows), `16px` (`--encore-corner-radius-larger-3` on macOS)
- Left copy: `14px` bold `"Preview of Spotify"` + `16px` `"Sign up to get unlimited songs and podcasts with occasional ads. No credit card needed."`
- Right CTA: `Sign up free` inverted white pill (`height: 48px`, `padding: 8px 32px`, `border-radius: 9999px`, `#000` text on `#fff`).

#### Variant B: Authenticated Player Bar (`dwp-now-playing-bar.2ed6a883.css`)
- **Container:** `.XLayAGgrqTrpVFc_E1ZX` (`height: 72px` desktop `--now-playing-bar-height`, `54px` compact variant), `background-color: var(--background-base, #181818)`, `border-radius: 8px`, `padding-inline: 8px 16px`, `transition: background-color 0.6s ease-in-out, color 0.6s ease-in-out`.
- **3-Column Grid (`.aMOiZ6s9f1VmnluxGzeR`):** `grid-template-columns: minmax(0, 1fr) auto minmax(max-content, 1fr); align-items: center; column-gap: 8px; height: 100%`.
  1. **Left (Now Playing Info):** `56×56px` square cover (`4px` radius), track title (`14px`), artist link (`11px`/`12px` `#b3b3b3`), `+` Save button (`16×16px`), optional Jam facepile (`.WF0mwFQYuCxBgcVkvEWU`, `9px` radius avatars with `12px` overlap and `3px` radial-gradient cutout mask).
  2. **Center (Playback Controls & Progress Slider):**
     - Buttons: `Shuffle` (`32×32px`), `Previous` (`32×32px`), `Play/Pause` (`32×32px` white circle `#fff` with `#000` icon), `Next` (`32×32px`), `Repeat` (`32×32px`).
     - Active Toggle Indicator (`.IUYGQ1ar_HJsjBhthonA`): Active color `#1db954`, hover `#1ed760`, pressed `#ffffffb3`, with `4×4px` circular dot at `bottom: 0; left: 50%; transform: translate(-50%)`.
     - **Progress Bar (`.MbidQHvqf122sYtmWWJZ` / `[data-testid="playback-progressbar"]`):**
       - Track height: `4px`–`6px` (`border-radius: 9999px`), resting state scaled vertically `--npb-progress-track-transform: scaleY(0.5)`.
       - On bar hover or `:focus-within`: scales to `scaleY(1)` (`0.25s cubic-bezier(.4, 0, .6, 1)`), active fill turns from `#ffffff` to `#1db954`, and `12×12px` circular scrubber thumb appears (`box-shadow: 0 2px 4px rgba(0,0,0,0.5)`).
       - Timestamps (`playback-position`, `playback-duration`): `12px` tabular numerals (`#b3b3b3`).
  3. **Right (Utility & Volume Bar):**
     - Action icons (`32×32px`): Now Playing View, Lyrics, Queue, Connect to a device, Fullscreen.
     - **Volume Bar (`[data-testid="volume-bar"]`, `.dsl5x4j2QJRUvU2Fud50`):**
       - Mute toggle button (`32×32px`, `border-radius: 50%`) + `flex: 0 125px` (`125px` wide) horizontal slider (same `4px` track, white fill → `#1db954` on hover + `12px` scrubber knob).
       - Compact mode (`.EcHuTf6xmwloutl2qGA0`): Popover volume slider (`bg: #333`, `border-radius: 4px`, `padding: 4px 8px`, `transform: rotate(-90deg)`, fades in `opacity: 0 → 1` over `0.1s ease-in 0.1s`).

### 3.8 Overlays: Context Menus, Modals, Tooltips, Snackbars

1. **Context Menu (`#context-menu [role="menu"]`):**
   - `width: 250px` (min-width ~`196px`, max-width ~`350px`), `bg: #282828`, `border-radius: 4px`, `padding: 4px`, `box-shadow: 0 16px 24px rgba(0,0,0,0.3), 0 6px 8px rgba(0,0,0,0.2)`.
   - Menu Items (`[role="menuitem"]`): `height: 40px`, `padding: 8px 8px 8px 12px`, `font-size: 14px` (`13.33px`–`14px`), `color: rgba(255,255,255,0.9)`.
   - Hover: `bg: rgba(255,255,255,0.1)`, `color: #ffffff`, `border-radius: 2px`.
   - Disabled item (e.g., `Report` when logged out): `color: rgba(255,255,255,0.5)`.
   - Submenu items (`Add to folder`, `Share`) show right-aligned `16×16px` caret `▸`; external links show external-link icon; dividers are `1px solid rgba(255,255,255,0.1)`.
2. **Modals (`ReactModalPortal` → `[role="dialog"]`):**
   - Backdrop: `rgba(0, 0, 0, 0.7)` (`#000000b3`) to `rgba(0,0,0,0.75)` dimming overlay.
   - **Play/Auth Upsell Modal (`810px` two-column desktop / `544×436px` standard):**
     - `border-radius: 8px`–`10px`, `padding: 64px` (desktop wide) or `56px` (vertical), dynamic color-extracted gradient background (`#282828` fallback).
     - Left: `300×300px` rounded (`8px`) cover art; Right: `32px` (`700`) headline, `#1ed760` `Sign up free` pill, bordered `Download app` pill, underlined `Log in` link, and `Close` tertiary button centered below.
   - **Language Selection Modal (`[data-testid="language-selection-modal"]`):** `max-width: 978px`, `height: 588px`, `bg: #282828`, `border-radius: 8px`, 4-column responsive grid (`repeat(4, 1fr)` → `repeat(2, 1fr)` `<=991px` → `1fr` `<=767px`).
3. **Tooltips (`[data-tippy-root]`, `.BZtenCo63gr6Pz1mZxrC`):**
   - `bg: #282828` (or `#4687d6` activation info, `#e61e32` error), `color: #ffffff`, `font-size: 14px`, `padding: 4px 8px`, `border-radius: 4px`, `max-width: 50ch`, `-webkit-line-clamp: 4`, `box-shadow: 0 16px 24px rgba(0,0,0,0.3), 0 6px 8px rgba(0,0,0,0.2)`, `z-index: 9999`.
4. **Toast / Snackbars (`_goober` / Notistack):**
   - Fixed bottom-center (`bottom: 14px; left: 50%; transform: translateX(-50%); z-index: 1400`), `min-width: 288px`, `padding: 6px 16px`, `border-radius: 4px`, `font-size: 0.875rem` (`14px`), `line-height: 1.43`, `bg: #313131` (or semantic `#43a047`, `#d32f2f`, `#ff9800`, `#2196f3`).

---

## 4. Icons & Assets

### 4.1 Icon System Architecture

Spotify does **not** use an icon font or an external SVG `<use>` sprite sheet. All UI icons are **inline `<svg>` components** rendered via Encore (`data-encore-id="icon"`, class `.e-101111-icon`):

```css
.e-101111-icon {
  fill: var(--encore-icon-fill, currentColor);
  height: var(--encore-icon-height, var(--encore-graphic-size-decorative-base)); /* 24px */
  width: var(--encore-icon-width, var(--encore-graphic-size-decorative-base));   /* 24px */
}
.e-101111-icon * { vector-effect: non-scaling-stroke; }
[dir="rtl"] .e-101111-icon--auto-mirror { transform: scaleX(-1); }
```

- **ViewBoxes:** Exclusively `0 0 16 16` (for `12px`–`16px` micro/inline icons: `+`, `▶`, `•••`, volume, tracklist actions, chevrons) and `0 0 24 24` (for `24px`–`32px` navigation/hero icons: Spotify logo, Home, Search, Browse, Play `56px` button icon, Library).
- **Graphic Size Token Scale:**
  - Decorative: `12px` (`smaller-2`), `16px` (`smaller`), `24px` (`base`), `32px` (`larger`), `40px` (`larger-2`), `48px` (`larger-3`), `64px` (`larger-4`), `88px` (`larger-5`).
  - Informative (`rem`): `0.75rem`, `1rem`, `1.5rem`, `2rem`, `2.5rem`, `3rem`, `4rem`, `5.5rem`.

### 4.2 Image Sizing & Loading Patterns

Images are served from `https://i.scdn.co/image/...` and `https://charts-images.scdn.co/...` using `object-fit: cover`:

| Context | Rendered Size | Border Radius | Shadow / Effect |
| :--- | :--- | :--- | :--- |
| User / Playlist Owner Avatar | `24 × 24px` | `50%` | `none` |
| Tracklist Row Thumbnail | `40 × 40px` | `4px` | `none` |
| Now-Playing Bar Cover Art | `56 × 56px` | `4px` | `--npb-dodo-cover-shadow: #0006` |
| Search Top Result Hero | `92 × 92px` | `4px` (or `50%` Artist) | `0 8px 24px rgba(0,0,0,0.5)` |
| Search Category Card Art | `~100 × 100px` | `4px` | Rotated `25deg` |
| Home / Shelf Card Cover | `172 × 172px` | `6px` (or `50%` Artist) | Color placeholder behind image |
| Playlist / Album Hero Cover | `232 × 232px` | `4px` | `0 4px 60px rgba(0,0,0,0.5)` |
| Lazy Image Placeholder | Parent fill | Inherits `--encore-image-border-radius` | `.e-101111-legacy-image__placeholder-image--lazy`: `filter: blur(20px); transform: scale(1.03)` |

---

## 5. Animations, Transitions & Loading States

### 5.1 Motion Tokens (`web-player.3c8775f0.css`)

| Token | Value | Usage |
| :--- | :--- | :--- |
| `--encore-shortest-1` | `50ms` | Immediate `:hover` transitions on buttons & inputs |
| `--encore-shortest-2` | `100ms` (`0.1s`) | Button loading content fade, input box-shadow, icon color change |
| `--encore-shortest-3` | `150ms` (`0.15s`) | Button scale/bg (`Log in`, `Sign up`, `Browse`), chip icon scale (`1.17`) |
| `--encore-shortest-4` | `200ms` (`0.2s`) | Productive exit duration, tag background/color transitions |
| `--encore-short-1` | `250ms` (`0.25s`) | Productive enter duration, progress bar hover expansion, top bar tint |
| `--encore-short-2` | `300ms` (`0.3s`) | Progress bar indicator width transition, global nav opacity fade |
| `--encore-productive` | `cubic-bezier(0.3, 0, 0, 1)` | Standard UI micro-interactions |
| `--encore-productive-decelerate` | `cubic-bezier(0, 0, 0.2, 1)` | Entering elements (focus rings, tooltips, card Play button reveal) |
| `--encore-productive-accelerate` | `cubic-bezier(0.8, 0, 1, 1)` | Exiting elements |

### 5.2 Key Interaction & Scroll-Driven Animations

- **Button Hover Scale:** `--encore-button-hover-scale: 1.04` on primary CTAs (`Log in`, `Play`, `Follow`, `English`). Resets to `scale(1)` on `:active`.
- **Card Hover Play Button:** Fades in (`opacity: 0 → 1`) and translates upward into position over `0.2s–0.3s cubic-bezier(0.3, 0, 0, 1)`.
- **Color Extraction Cross-Fade:** Now-playing bar and sticky top bar interpolate background colors smoothly over `0.6s ease-in-out` (`--now-playing-color-transition-duration`).
- **CSS Scroll-Driven Animations (`@supports (animation-timeline: ...)`):**
  - `--main-view-scroll`: Fades sticky header background opacity from transparent to extracted entity color on scroll.
  - `--carousel-scroller`: Automatically reveals/hides horizontal shelf left/right fade masks and `<` / `>` carousel buttons based on scroll offset.
- **Loading & Skeleton Shimmer States:**
  - **Skeleton Shimmer:** Multiple tracklist/card placeholder surfaces (`[data-testid="tracklist-row-placeholder"]`, `.m5Mcec0r0tkAfbvSFDFR:after`, `.JocR4JisxtdgC0dzgbWG:after`) use an `::after` pseudo-element sweeping `linear-gradient(90deg, transparent, rgba(255,255,255,0.10), transparent)` with `@keyframes { 0% { transform: translate(-100%); } to { transform: translate(100%); } }` over `2s infinite`.
  - **Progress Circles & Dots:** `.e-101111-progress-circle__indeterminate` (`1s linear infinite` 360° rotation) and 3-dot loader `.e-101111-progress-dots__dot` (`1.32s linear infinite`, staggered by `0s`, `0.1s`, `0.2s`).
  - **Tooltip Fade-in:** `0.2s ease-in-out` opacity `0 → 1`.

---

## 6. Accessibility

### 6.1 Landmarks, ARIA Roles & Semantics

- **Skip Link:** First interactive element in `#global-nav-bar` is `a.e-101111-skip-link` (`"Skip to main content"`, `z-index: 9999`), clipped via `clip-path: inset(50%)` until `:focus-visible`, when it expands to `padding: 16px 16px 20px`.
- **Observed ARIA Roles:** `navigation` (`<nav>`), `main`, `search` / `combobox` (Search input), `grid` + `row` + `gridcell` (Tracklists with `aria-rowcount`), `list` + `listitem` (Card shelves), `menu` + `menuitem` (Context menus), `dialog` (`ReactModalPortal` dialogs), `checkbox` (`aria-checked` on Search filter chips), `tooltip` (`#hover-or-focus-tooltip`), `img` (`aria-label="Spotify"` on logo; decorative icons marked `aria-hidden="true"`).
- **Accessible Labels:** Every icon-only button carries explicit `aria-label` (e.g., `"Home"`, `"Browse"`, `"Clear search field"`, `"Play Today's Top Hits"`, `"Save to Your Library"`, `"More options for Babydoll by Jamie Miller"`).

### 6.2 Keyboard Navigation & Focus Indicators

- **Focus Ring System:**
  - Global `no-focus-outline` class suppresses mouse-click focus outlines while preserving `:focus-visible` for keyboard navigation.
  - Encore buttons: `outline: 2px solid var(--text-base)` (`#ffffff`), `outline-offset: -2px` (or `-4px` on `--primary`).
  - Search Input: `box-shadow: inset 0 0 0 2px #ffffff`.
  - Programmatic containers (`[tabindex="-1"]:focus-visible`, `main.main-view-container:focus`): `outline: 5px auto #3673d4`.
- **Tab Order Observed (Home):** Global Nav (`Skip to main content` → Spotify Logo → Home → Search Input → Browse → Nav links → Install App → Sign up → Log in) → Left Sidebar (`Your Library` Create → Promo CTAs → Legal links → Language button) → Main View (`Show all` link → First shelf card → next shelf `Show all` → next shelf card...) → Bottom Banner (`Sign up free`).
- **Motion, Contrast & RTL Support:**
  - `17` `@media (prefers-reduced-motion: reduce)` rules disable shimmer animations, scroll smooth behavior, and color transitions (`transition: none`).
  - `@media (prefers-contrast: more)` rules boost border/text contrast.
  - `[dir="rtl"]` rules mirror icons (`.e-101111-icon--auto-mirror`), radial gradients, and chip scroll masks.

---

## 7. Captured & Annotated Visual Reference

All screenshots are stored in [`spotify-re/screenshots/`](file:///c:/Users/panth/Desktop/Reverse%20Eng%20lab/spotify-re/screenshots/):

| View / State | Screenshot File | Key Visual Observations |
| :--- | :--- | :--- |
| **Home (Clean Viewport)** | [01b-home-clean.png](file:///c:/Users/panth/Desktop/Reverse%20Eng%20lab/spotify-re/screenshots/01b-home-clean.png) | 3-area shell (`global-nav` 64px, `left-sidebar`, `main-view`), square entity cards (`Trending songs`), circular artist cards (`Popular artists`), purple-to-blue gradient `Preview of Spotify` banner. |
| **Home (Full Page)** | [01-home-full.png](file:///c:/Users/panth/Desktop/Reverse%20Eng%20lab/spotify-re/screenshots/01-home-full.png) | Full vertical shelf stack and footer layout. |
| **Card Hover State** | [08b-card-hover-real.png](file:///c:/Users/panth/Desktop/Reverse%20Eng%20lab/spotify-re/screenshots/08b-card-hover-real.png) | `#1f1f1f` card surface highlight, `#1ed760` `48×48px` circular Play button revealed at bottom-right of cover, shelf `>` next chevron revealed. |
| **Search Browse Categories** | [02-search.png](file:///c:/Users/panth/Desktop/Reverse%20Eng%20lab/spotify-re/screenshots/02-search.png) | 3-column grid of vibrant category cards (`Music`, `Podcasts`, `Audiobooks`, `Live Events`, etc.) with tilted `25deg` cover art. |
| **Search Results (`taylor swift`)** | [02b-search-results.png](file:///c:/Users/panth/Desktop/Reverse%20Eng%20lab/spotify-re/screenshots/02b-search-results.png) | Filter chip bar (`All` selected white pill + `#ffffff1a` inactive pills), `Top result` hero card alongside 4-row `Songs` list and `Featuring` carousel. |
| **Search Focused Input** | [14-search-focused-typing.png](file:///c:/Users/panth/Desktop/Reverse%20Eng%20lab/spotify-re/screenshots/14-search-focused-typing.png) | `#2a2a2a` fill, `inset 0 0 0 2px #ffffff` active ring, `×` clear button beside `Browse`. |
| **Playlist View** | [03-playlist.png](file:///c:/Users/panth/Desktop/Reverse%20Eng%20lab/spotify-re/screenshots/03-playlist.png) | Full-bleed playlist banner, `96px` `SpotifyMixUITitle` `800` heading, green `56×56px` Play + Shuffle/Add/More + `List` toggle, 5-column tracklist grid with `E` badges. |
| **Tracklist Row Hover** | [15-tracklist-row-hover.png](file:///c:/Users/panth/Desktop/Reverse%20Eng%20lab/spotify-re/screenshots/15-tracklist-row-hover.png) | `#ffffff1a` row highlight (`4px` radius), `#` index replaced by Play triangle, `(+)` Save and `•••` More icons revealed. |
| **Album View** | [04-album.png](file:///c:/Users/panth/Desktop/Reverse%20Eng%20lab/spotify-re/screenshots/04-album.png) | Red-extracted hero gradient, `232×232px` cover with `0 4px 60px rgba(0,0,0,0.5)` shadow, 3-column tracklist without Album/Date columns. |
| **Artist View** | [05b-artist-clean.png](file:///c:/Users/panth/Desktop/Reverse%20Eng%20lab/spotify-re/screenshots/05b-artist-clean.png) | Full-bleed artist hero photo, `96px` title, monthly listeners subhead, `Follow` bordered pill (`1px solid #7c7c7c`), `Popular` numbered track rows with play counts. |
| **Genre View (`Pop`)** | [06-genre.png](file:///c:/Users/panth/Desktop/Reverse%20Eng%20lab/spotify-re/screenshots/06-genre.png) | Vibrant pink gradient hero header (`Pop`) transitioning into `#121212` shelves (`All Things Pop`). |
| **Sidebar `+ Create` Popover** | [10-create-popover-or-modal.png](file:///c:/Users/panth/Desktop/Reverse%20Eng%20lab/spotify-re/screenshots/10-create-popover-or-modal.png) | `+` rotates/switches to `×`; elevated popover listing `Playlist`, `Blend`, and `Folder` options with circular icons. |
| **Context Menu (`•••`)** | [11-context-menu.png](file:///c:/Users/panth/Desktop/Reverse%20Eng%20lab/spotify-re/screenshots/11-context-menu.png) | `250px` wide `#282828` menu with `40px` rows, disabled `Report` item (`rgba(255,255,255,0.5)`), submenu `▸` indicators, external link icon. |
| **Play / Auth Modal** | [12-play-modal.png](file:///c:/Users/panth/Desktop/Reverse%20Eng%20lab/spotify-re/screenshots/12-play-modal.png) | `810px` two-column modal with cover art, `"Start listening with a free Spotify account"`, `#1ed760` `Sign up free` pill, bordered `Download app` pill, `Log in` link, `Close` button. |
| **Hover Tooltip (`Home`)** | [13-tooltip.png](file:///c:/Users/panth/Desktop/Reverse%20Eng%20lab/spotify-re/screenshots/13-tooltip.png) | Tippy `#282828` `4px`-radius tooltip (`Home`, `14px`, `4px 8px` padding) positioned beneath hovered button. |
| **Responsive: Tablet (`768px`)** | [07-responsive-tablet.png](file:///c:/Users/panth/Desktop/Reverse%20Eng%20lab/spotify-re/screenshots/07-responsive-tablet.png) | Compact `320px` sidebar, search bar collapsed to `48×48px` circle icon, top nav links hidden. |
| **Responsive: Mobile (`375px`)** | [07-responsive-mobile.png](file:///c:/Users/panth/Desktop/Reverse%20Eng%20lab/spotify-re/screenshots/07-responsive-mobile.png) | Collapses search bar to icon and `+ Create` to `+` icon; desktop grid shell remains fixed-width unless mobile-web UA is served. |
