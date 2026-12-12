/**
 * worksNav.test.ts
 *
 * Jest unit tests (jest-expo preset) of src/lib/worksNav.ts, the link between the Works list and the previous / next
 * navigation of the Work detail page.
 * - publishWorks / subscribeWorks / getWorks: subscribers are told about changes only, the snapshot is a new object.
 * - loadMoreWorks: calls the registered loader, no-op once it is unregistered.
 * - revealWorkCard: a card in view is measured in place; a card out of view (or not mounted) is first scrolled to by
 *   the list revealer; without list, the measure (possibly {}) is returned as is.
 * Run with `npm test` (watch mode) or `npx jest --ci`.
 */

/* global describe, it, expect, jest */
import {
   getWorks,
   loadMoreWorks,
   publishWorks,
   registerWorkCard,
   revealWorkCard,
   setLoadMoreWorks,
   setWorkCardRevealer,
   subscribeWorks,
} from "@/src/lib/worksNav" // Code under test

// Two works fixtures
const works = [{ id: "a" }, { id: "b" }]

// Card rects: image fully in view (window height in the Jest preset: 1334)
const inView = { zoomX: 20, zoomY: 300, zoomW: 350, zoomH: 140 }
// Card rects: image under the list header
const underHeader = { zoomX: 20, zoomY: 10, zoomW: 350, zoomH: 140 }

describe("publishWorks", () => {
   it("tells subscribers about changes only", () => {
      const listener = jest.fn()
      const unsubscribe = subscribeWorks(listener)
      publishWorks(works, true)
      const snapshot = getWorks()
      expect(snapshot).toEqual({ works, hasMore: true })
      publishWorks(works, true)
      expect(listener).toHaveBeenCalledTimes(1)
      expect(getWorks()).toBe(snapshot)
      unsubscribe()
      publishWorks([], false)
      expect(listener).toHaveBeenCalledTimes(1)
   })
})

describe("loadMoreWorks", () => {
   it("calls the registered loader until it is unregistered", () => {
      const loader = jest.fn()
      const unregister = setLoadMoreWorks(loader)
      loadMoreWorks()
      unregister()
      loadMoreWorks()
      expect(loader).toHaveBeenCalledTimes(1)
   })
})

describe("revealWorkCard", () => {
   it("measures a card in view without scrolling", async () => {
      const revealer = jest.fn(() => Promise.resolve())
      const unregisterRevealer = setWorkCardRevealer(revealer)
      const unregisterCard = registerWorkCard("a", () => Promise.resolve(inView))
      await expect(revealWorkCard("a")).resolves.toEqual(inView)
      expect(revealer).not.toHaveBeenCalled()
      unregisterCard()
      unregisterRevealer()
   })

   it("scrolls the list to a card out of view, then measures it", async () => {
      let rects = underHeader
      const revealer = jest.fn(() => {
         rects = inView
         return Promise.resolve()
      })
      const unregisterRevealer = setWorkCardRevealer(revealer)
      const unregisterCard = registerWorkCard("b", () => Promise.resolve(rects))
      await expect(revealWorkCard("b")).resolves.toEqual(inView)
      expect(revealer).toHaveBeenCalledWith("b")
      unregisterCard()
      unregisterRevealer()
   })

   it("scrolls to a card that is not mounted (recycled away)", async () => {
      let unregisterCard = () => {}
      const revealer = jest.fn(() => {
         unregisterCard = registerWorkCard("c", () => Promise.resolve(inView))
         return Promise.resolve()
      })
      const unregisterRevealer = setWorkCardRevealer(revealer)
      await expect(revealWorkCard("c")).resolves.toEqual(inView)
      unregisterCard()
      unregisterRevealer()
   })

   it("returns {} without list nor card", async () => {
      await expect(revealWorkCard("missing")).resolves.toEqual({})
   })
})
