/**
 * worksNav.ts
 *
 * Module-level link (no React context, like lib/chipFlight.ts) between the Works list and the Work detail, for the
 * previous / next navigation of the detail page.
 *
 * Who talks to whom:
 * - The Works screen (app/(drawer)/works/index.tsx) publishes the works it shows, in order and with its active filter
 *   (publishWorks), gives a way to load the next page (setLoadMoreWorks) and a way to scroll a card into view
 *   (setWorkCardRevealer).
 * - Each WorkCard (components/WorkCard.tsx) registers how to measure its image and chips (registerWorkCard), keyed by
 *   work id (cards are recycled by FlashList: the registration follows the id).
 * - The detail page (screens/WorkDetail.tsx) reads the works (useSyncExternalStore with subscribeWorks / getWorks) to
 *   find the previous and next ones, and before the reverse zoom asks for the rects of the card of the work it shows
 *   (revealWorkCard): the list is scrolled instantly behind the opaque detail page when that card is not in view.
 *
 * Rects use the route params format of the zoom transition: { zoomX, zoomY, zoomW, zoomH, chipsX, ... } in window
 * coordinates (see measureZoomSource in hooks/useZoomTransition.tsx).
 */

import { Dimensions } from "react-native" // Window height (is the card in view?)

import type { GhostPost } from "@/src/types/ghost" // A work

// Works shown by the list
export interface WorksNavState {
   // Works in list order (filter applied)
   works: GhostPost[]
   // More pages can be loaded
   hasMore: boolean
}

// Measured rects of a card, as zoom transition params ({} when not measurable)
export type CardRects = Record<string, number>

// Measures the image and chips of a mounted card
type CardMeasure = () => Promise<CardRects>
// Scrolls the list so the card of a work is rendered and in view
type CardRevealer = (id: string) => Promise<void>

// A card whose image top is above this line (px from the window top) is under the list header: scroll it into view
const VISIBLE_TOP = 100
// Same at the bottom of the window
const VISIBLE_BOTTOM_MARGIN = 24

// Current state (a new object on each change, as useSyncExternalStore needs)
let state: WorksNavState = { works: [], hasMore: false }
// Subscribed detail pages
const listeners = new Set<() => void>()
// Loads the next page of the list, null when no list is mounted
let loadMore: (() => void) | null = null
// Scrolls the list to a card, null when no list is mounted
let revealer: CardRevealer | null = null
// Mounted cards: work id -> measure function
const cards = new Map<string, CardMeasure>()

// Called by the Works screen when its shown works change
export const publishWorks = (works: GhostPost[], hasMore: boolean) => {
   if (state.works === works && state.hasMore === hasMore) return
   state = { works, hasMore }
   listeners.forEach((listener) => listener())
}

// useSyncExternalStore subscription; returns the unsubscribe function
export const subscribeWorks = (listener: () => void) => {
   listeners.add(listener)
   return () => {
      listeners.delete(listener)
   }
}

// useSyncExternalStore snapshot
export const getWorks = () => state

// Registers the next page loader of the Works screen; returns the unregister function (useEffect cleanup)
export const setLoadMoreWorks = (fn: () => void) => {
   loadMore = fn
   return () => {
      if (loadMore === fn) loadMore = null
   }
}

// Asks the list for its next page (no-op without list)
export const loadMoreWorks = () => loadMore?.()

// Registers the card scroller of the Works screen; returns the unregister function
export const setWorkCardRevealer = (fn: CardRevealer) => {
   revealer = fn
   return () => {
      if (revealer === fn) revealer = null
   }
}

// Registers a mounted card; returns the unregister function (only removes its own registration)
export const registerWorkCard = (id: string, measure: CardMeasure) => {
   cards.set(id, measure)
   return () => {
      if (cards.get(id) === measure) cards.delete(id)
   }
}

// Rects of the card of a work, {} when it is not mounted
const measureCard = (id: string): Promise<CardRects> => cards.get(id)?.() ?? Promise.resolve({})

// True when the measured card image is fully in view
const isInView = (rects: CardRects) => {
   const { height } = Dimensions.get("window")
   const { zoomY, zoomH } = rects
   return (
      zoomY !== undefined &&
      zoomH !== undefined &&
      zoomY >= VISIBLE_TOP &&
      zoomY + zoomH <= height - VISIBLE_BOTTOM_MARGIN
   )
}

// Rects of the card of a work for the reverse zoom: measured in place when the card is in view, otherwise after
// scrolling the list to it. {} when the card cannot be shown (no list, work not in the list)
export const revealWorkCard = async (id: string): Promise<CardRects> => {
   const rects = await measureCard(id)
   if (isInView(rects) || !revealer) return rects
   await revealer(id)
   return measureCard(id)
}
