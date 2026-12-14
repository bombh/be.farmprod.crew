/**
 * works.test.ts
 *
 * Jest unit tests (jest-expo preset) of src/utils/works.ts, the pure helpers of the Works list filters.
 * Fixtures mimic Ghost posts: two internal tags ("#work", "#farmprod") followed by the public "City (CC)" and
 * year tags.
 * - getWorkTags: public tags become `{ type, slug, label }` chips (city vs year, parentheses removed); missing tags
 *   give [].
 * - filterWorks: no slug returns everything; a year or city slug keeps only the matching works; an unknown slug
 *   returns [].
 * - toWorkView: title / excerpt without parentheses, custom_excerpt fallback, w300 / w1000 images, chips and their
 *   "City • Year" text; no image gives undefined images.
 * Run with `npm test` (watch mode) or `npx jest --ci`.
 */

/* global describe, it, expect */
import { filterWorks, getWorkTags, toWorkView } from "@/src/utils/works" // Helpers under test

// Builds a Ghost tag fixture
const tag = (name: string, slug: string) => ({ name, slug })
// The two internal tags every post starts with (must be ignored by the helpers)
const internal = [tag("#work", "hash-work"), tag("#farmprod", "hash-farmprod")]

// Three posts: one in Liège 2021, one in Brussels 2019, one without any tag
const posts = [
   {
      id: "1",
      title: "Wall in Liège",
      excerpt: "Big mural",
      tags: [...internal, tag("Liège (BE)", "liege-be"), tag("2021", "2021")],
   },
   {
      id: "2",
      title: "Train",
      excerpt: "Night session",
      tags: [...internal, tag("Brussels (BE)", "brussels-be"), tag("2019", "2019")],
   },
   { id: "3", title: "No tags", excerpt: "", tags: [] },
]

// Chips extracted from the tags of a work
describe("getWorkTags", () => {
   it("returns the public tags as year / city chips", () => {
      expect(getWorkTags(posts[0].tags)).toEqual([
         { type: "city", slug: "liege-be", label: "Liège BE" },
         { type: "year", slug: "2021", label: "2021" },
      ])
   })

   it("also skips the # tags after the first two", () => {
      const tags = [...internal, tag("Genève (SW)", "geneve-sw"), tag("#Import 2026-12-11 01:08", "hash-import")]
      expect(getWorkTags(tags)).toEqual([{ type: "city", slug: "geneve-sw", label: "Genève SW" }])
   })

   it("handles missing tags", () => {
      expect(getWorkTags(undefined)).toEqual([])
   })
})

// Filtering of a list of works by tag slug
describe("filterWorks", () => {
   it("returns everything without filter", () => {
      expect(filterWorks(posts)).toHaveLength(3)
   })

   it("filters by year or city slug", () => {
      expect(filterWorks(posts, "2021").map((p) => p.id)).toEqual(["1"])
      expect(filterWorks(posts, "brussels-be").map((p) => p.id)).toEqual(["2"])
      expect(filterWorks(posts, "dakar-sn")).toEqual([])
   })
})

describe("toWorkView", () => {
   it("builds the displayed data of a work", () => {
      const view = toWorkView({
         id: "9",
         title: "Wall (old)",
         custom_excerpt: "Painted (2021)",
         feature_image: "https://farmprod.be/content/images/2021/wall.jpg",
         tags: posts[0].tags,
      })
      expect(view).toEqual({
         id: "9",
         title: "Wall old",
         excerpt: "Painted 2021",
         imgHeader: "https://farmprod.be/content/images/size/w1000/2021/wall.jpg",
         imgThumb: "https://farmprod.be/content/images/size/w300/2021/wall.jpg",
         chips: getWorkTags(posts[0].tags),
         tagText: "Liège BE • 2021",
      })
   })

   it("has no images without feature image", () => {
      const view = toWorkView({ id: "3", feature_image: null })
      expect(view.imgHeader).toBeUndefined()
      expect(view.imgThumb).toBeUndefined()
      expect(view.title).toBe("")
   })
})
