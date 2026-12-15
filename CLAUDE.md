# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project Overview

React Native mobile app built with **Expo SDK 58** (React 19.3, React Native 0.88) and **expo-router** (navigation built in: import from `expo-router`, `expo-router/drawer`, never from `@react-navigation/*`) for the FARMPROD street art collective. Showcases works, artists, tours (interactive maps), and a 20-year anniversary section. Content is managed via a headless **Ghost CMS** API.

## Commands

```bash
npm start          # Start Expo dev server (clears cache)
npm run ios        # Run on iOS simulator
npm run android    # Run on Android emulator
npm run web        # Run on web
npm run lint       # Expo linter
npm test           # Jest in watch mode (jest-expo preset, minimal test coverage)
```

EAS Build: configured via `eas.json` with development, preview, and production profiles.

## Architecture

### Routing (expo-router, file-based)

All routes live in `src/app/`. The root `index.tsx` redirects to `/works`. A `(drawer)` route group wraps all screens in drawer navigation:

- `(drawer)/works/` — list, detail, pictures (image gallery)
- `(drawer)/artists/` — grid of artist cards
- `(drawer)/tours/` — list + detail with interactive maps
- `(drawer)/20years/` — anniversary content + gallery
- `(drawer)/about/` — about page

### Data Fetching

Custom hooks in `src/hooks/`, built on **TanStack Query** + **axios** (shared client, disk persistence and `toLegacyResult` in `lib/queryClient.ts`):

- **`useAPI`** — fetches from Ghost CMS (`/ghost/api/content/`). Takes HTTP method, endpoint, and optional query params. Ghost posts = works, authors = artists, pages = static content. The same file also exports `useInfiniteAPI` (paginated Works list) and `prefetchAPI`.
- **`useFetch`** — generic fetch for external JSON (tour map data from `map.farmprod.be`), cached on disk so a visited tour works offline.

Both refetch when their inputs change, abort cancelled requests (AbortSignal) and return `{ data, isLoading, error, isError, refetch }`.

API credentials are in `.env` as `EXPO_PUBLIC_API_BASE_URL` and `EXPO_PUBLIC_API_KEY`.

### Styling

**NativeWind v4** (Tailwind CSS for React Native, `className` prop) with config in `tailwind.config.js`.
Very important to use NativeWind whenever it is possible, and avoiding classic style.
Custom font: `PermanentMarker-Regular`.

- `metro.config.js` wraps the config with `withNativeWind(config, { input: "./global.css" })`
- `global.css` holds the Tailwind directives and is imported in `src/app/_layout.tsx`
- `babel.config.js`: `babel-preset-expo` with `jsxImportSource: "nativewind"` + `nativewind/babel` preset
- Third-party components need `cssInterop()` to accept `className` (expo-image `Image` and `MapView` in `src/app/_layout.tsx`, `FontAwesome6` in `AppDrawer.tsx`)
- Use `gap-*` instead of `space-x-*` / `space-y-*`

### Key Libraries

- **@shopify/flash-list** — performant list rendering (used instead of FlatList)
- **expo-image** — optimized images with placeholders and size transforms (`/size/w300/`, `/size/w600/`)
- **react-native-reanimated** — all animations (entry animations of list items via `MotionView`, elastic easing)
- **@tanstack/react-query** — data cache (see Data Fetching)
- **react-native-maps** — interactive tour maps with custom markers
- **@gorhom/bottom-sheet** — modal sheets on map detail views
- **react-native-gesture-image-viewer** — zoomable image galleries (swipe, pinch / double-tap zoom, swipe down to close)
- **react-native-reanimated v4** + **react-native-worklets** (required peer dep), **react-native-gesture-handler v3**
- **@react-native-vector-icons/*** — icons (`fontawesome6`, `material-icons`); FontAwesome6 needs `iconStyle="solid"` / `"brand"` (default is regular)

### Component Organization

- `src/components/app/` — shared UI (Chip, GlassButton, Loading, LoadingGate, MotionView, Parallax, RenderHtml, ScreenTitle, TagChips, TitleStrip, VideoCard, ZoomImage)
- `src/components/map/` — Map, MapMarker, MapModal, TourFilmstrip (photos of the sheet), TourProgress (tour progress bar), ActiveMarker (bouncing highlight of the point shown in the sheet); the tour map loading overlay is `Loading` (`components/app/Loading.tsx`), like every data screen
- `src/components/` — feature cards (WorkCard, ArtistCard, TourCard), WorkFilmstrip (previous / next transition)
- `src/layouts/` — navigation layouts (AppDrawer, HeaderDrawer, HeaderBack, StackNoHeader)
- `src/screens/` — reusable screen components (Gallery, WorkDetail)
- `src/hooks/` — besides the data hooks: useWorkFilmstrip / useTourFilmstrip (previous / next), useZoomTransition and useChipFlight (Works list <-> detail), useTourIntro (tour fly-over), useTransitionEnd, useUserLocation, useThemeColors, useMenuReset, useParallaxScroll
- `src/lib/` — non-React modules: filmstrip (shared filmstrip core), worksNav (Works list <-> detail link), chipFlight, queryClient, theme (light / dark preference), ignoredWarnings
- `src/utils/` — `html.ts` (HTML parsing/cleaning for Ghost CMS content: extracts images and YouTube / Vimeo embeds, strips unwanted tags; a video is shown as a thumbnail that opens its app or the browser, no in-app player), `works.ts` (Ghost posts helpers), `geo.ts` (distances), `share.ts`, `links.ts` (Facebook / Instagram links: native app if installed, else web)
- `src/constants/` — `animations.ts` (shared entry animation configs: `from` / `animate` / `transition`, played by `MotionView`), `features.ts` (feature flags)
- `src/data/` — Google Maps styles (`mapStyle.json`, `mapStyleDark.json`)
- `src/types/` — shared types (`ghost.ts` for Ghost CMS data, `map.ts` for tour map data) and global declarations (`react-query.d.ts`, `jest.d.ts`)

### Patterns

- No global state management — local state + props + navigation params
- `useTransitionEnd` hook delays heavy renders (maps) until screen transitions complete
- Work detail previous / next ("filmstrip", `hooks/useWorkFilmstrip.tsx`): the Works list publishes its shown works (filter applied) through `lib/worksNav.ts`; the detail keeps the shown work as local state (no route change) and, on back, the list scrolls to that work's card so the reverse zoom lands on it
- Tour point sheet previous / next ("Pellicule cascade", `hooks/useTourFilmstrip.tsx`): same filmstrip motion for the photo, the black text block slides down out of the sheet and back up with its lines cascading in; the tour loops (after the last point comes the first; chevrons always shown, swipe loops too; the strip position is an unbounded virtual index wrapped with `wrapIndex`), the chevrons are centered on the group logo (or on the name line), and the map camera follows through `MapHandle.focusPoint`. Both filmstrips share their sizes, timings and swipe maths in `lib/filmstrip.ts` (`loop` mode of `dragStrip` / `releaseStrip`, tours only; Works do not loop)
- Android back: the detail screens (Works, Tours) have no back button on Android (`BackBar` in `layouts/HeaderBack.tsx`), the system back goes back (reverse zoom on the work detail); on a tour, it first closes the point sheet (`MapModal`). iOS keeps the button
- Works zoom on Android: the list is hidden while an opened detail covers it (`zoomListHidden` in `hooks/useZoomTransition.tsx`) and shown again as soon as a close starts; drawn under the transparent modal, it stopped Android from drawing the detail page (blank header, blank page after a long scroll)
- Images whose view size is animated (filmstrip cells, zoom overlay) use `allowDownscaling={false}` and `cachePolicy="memory-disk"`: on Android expo-image reloads the image at every new view size (blank frames), and the default `disk` policy skips the memory cache
- System text size: every `Text` caps it with `maxFontSizeMultiplier` (2 for reading text, 1.4 for titles, chips and labels), so layouts hold from the smallest to the largest setting (iOS accessibility sizes); the title strips (`TitleStrip`) ignore it (`allowFontScaling={false}`): they are animated by the transitions and must match their animated copy
- Console statements are stripped in production via `babel-plugin-transform-remove-console`
- Portrait-only orientation
- Custom deep link scheme: `farmprod://`

## Code Style

- Name spelling: in any text, always **FARMPROD** (one word, all capitals), never "Farm Prod" / "Farmprod" / "FarmProd": UI strings, app.json display name and permission texts, docs, comments, tests. Technical identifiers keep their spelling (URLs, `be.farmprod.crew`, Expo `slug`, `farmprod://`, storage keys, emails)
- 3-space indentation
- No semicolons
- Prettier with `printWidth: 120`, single attribute per line
- TypeScript everywhere in `src/` (`.ts` / `.tsx`), `strict` mode on; root config files (`babel.config.js`, `metro.config.js`…) stay JS
- No `any` and no `@ts-ignore`; keep `!` and `as` rare and only where the value is guaranteed
- Typed routes (`typedRoutes`): use absolute paths (`"/works/detail"`); `.expo/types/router.d.ts` is regenerated by Metro (restart Expo if it comes back empty)
- Path alias: `@/*` maps to project root
