/**
 * works.ts
 *
 * Helpers around Ghost posts (= works) for the Works list filters and the Work detail screen.
 *
 * Ghost tag convention of the FARMPROD site: the first two tags of a post are internal (its categories, like "Works"
 * and "Murals"), and so is any tag starting with "#" (Ghost internal tags, like the "#Import <date>" tag added by a CMS
 * import); the others are the PUBLIC tags: a city written "City (CC)" and a 4-digit year. `getWorkTags` turns those
 * public tags into filter chips (type "year" or "city"), `filterWorks` keeps the works having a tag slug, and
 * `workDetailRequest` builds the Ghost request of one work so the detail screen and the prefetch done when a card is
 * pressed share the same react-query cache entry.
 *
 * Used by: app/(drawer)/works/index.tsx (filtering), components/WorkCard.tsx and screens/WorkDetail.tsx (chips,
 * detail request), components/app/TagChips.tsx. Unit tested in utils/__tests__/works.test.ts.
 */

// Helpers for the Works list filters (Ghost posts)
// Ghost tags: the first two and the "#..." ones are internal, the others are "City (CC)" and the year

import type { Method } from "axios" // HTTP method type of the useAPI request tuple

import type { GhostPost, GhostTag } from "@/src/types/ghost" // Ghost types: a work and its tags

// Year / city filter chip of a work
// Year / city filter chip of a work (shape consumed by TagChips)
export interface WorkTagChip {
   // Kind of chip: a 4-digit year or a city
   type: "year" | "city"
   // Ghost tag slug, used as the filter value
   slug: string
   // Text displayed on the chip (parentheses removed)
   label: string
}

// A year tag is exactly 4 digits
const YEAR_REGEX = /^\d{4}$/

// Display name of a tag: "Liège (BE)" -> "Liège BE" (parentheses dropped, trimmed); null-safe
export const cleanTagName = (name?: string | null) =>
   String(name ?? "")
      .replace(/[()]/g, "")
      .trim()

// True when the tag name is a 4-digit year like "2021"
export const isYearTag = (tag?: Pick<GhostTag, "name"> | null) => YEAR_REGEX.test(String(tag?.name ?? "").trim())

// Ghost internal tag: its name starts with "#"
const isHashTag = (tag?: Pick<GhostTag, "name"> | null) =>
   String(tag?.name ?? "")
      .trim()
      .startsWith("#")

// Public tags of a post: skips the first two and the "#..." ones; [] when tags is missing
const publicTags = (tags?: GhostTag[] | null) =>
   Array.isArray(tags) ? tags.slice(2).filter((tag) => !isHashTag(tag)) : []

/**
 * Year / city tags of a work, as filter chips: [{ type: "year" | "city", slug, label }]
 */
export const getWorkTags = (tags?: GhostTag[] | null): WorkTagChip[] =>
   publicTags(tags)
      .filter((tag) => tag?.slug && cleanTagName(tag.name))
      .map((tag) => ({ type: isYearTag(tag) ? "year" : "city", slug: tag.slug, label: cleanTagName(tag.name) }))

// Ghost request of a work detail page: shared by the detail screen and the prefetch on card press,
// so both use the same cache entry
// Returns the [method, endpoint, query] tuple for useAPI; id = Ghost post id
export const workDetailRequest = (id: string): [Method, string, string] => ["GET", `posts/${id}`, "include=authors"]

/**
 * Works having the given year / city tag slug (all works without slug).
 */
export const filterWorks = (posts: GhostPost[] = [], slug: string | null = null) =>
   slug ? posts.filter((post) => publicTags(post?.tags).some((tag) => tag?.slug === slug)) : posts

// Bug in expo if parentheses are used in a string (route params): they are removed from titles / excerpts
export const suppressParenthesis = (value: unknown) => String(value ?? "").replace(/[()]/g, "")

// Ghost image transforms (/size/w300/) only apply to images hosted by Ghost; undefined without image
export const resizeImage = (uri: string | null | undefined, size: "w300" | "w600" | "w1000") =>
   uri ? uri.replace("/images/", `/images/size/${size}/`) : undefined

// What the Works card and the Work detail display of a work (also the detail route params, as strings)
export interface WorkView {
   // Ghost post id
   id: string
   // Title without parentheses
   title: string
   // Excerpt without parentheses (custom_excerpt when the list used `fields=`)
   excerpt: string
   // Large image (w1000) of the detail header, undefined without image
   imgHeader?: string
   // Thumbnail (w300) of the card, undefined without image
   imgThumb?: string
   // Year / city chips
   chips: WorkTagChip[]
   // "City • Year" text of the chips
   tagText: string
}

// Builds the displayed data of a work from its Ghost post (shared by WorkCard and the previous / next navigation of
// the detail, so both show the same text and images)
export const toWorkView = (post: GhostPost): WorkView => {
   const chips = getWorkTags(post.tags)
   return {
      id: post.id,
      title: suppressParenthesis(post.title),
      excerpt: suppressParenthesis(post.excerpt ?? post.custom_excerpt),
      imgHeader: resizeImage(post.feature_image, "w1000"),
      imgThumb: resizeImage(post.feature_image, "w300"),
      chips,
      tagText: chips.map((chip) => chip.label).join(" • "),
   }
}
