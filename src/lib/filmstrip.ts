/**
 * filmstrip.ts
 *
 * Shared parts of the two "filmstrip" previous / next transitions, which must feel the same: the Work detail header
 * (hooks/useWorkFilmstrip.tsx, components/WorkFilmstrip.tsx) and the tour point sheet (hooks/useTourFilmstrip.tsx,
 * components/map/TourFilmstrip.tsx).
 *
 * Contains the thumbnail sizes (`stripGeometry`), the timings, springs and curves of the strip, and the worklets of
 * the swipe (`dragStrip` while the finger moves, `releaseStrip` on release), of a cell rect (`cellStyle`) and of the
 * shade of the side thumbnails (`sideShade`). Each transition keeps its own choreography (header handoff, text, black
 * block...).
 */

import { clamp, Easing } from "react-native-reanimated" // Clamp (worklet), curves

// Thumbnail width, as a fraction of the strip width
const THUMB_WIDTH = 0.4
// Distance between two thumbnails, as a fraction of the strip width
const THUMB_STRIDE = 0.46
// Thumbnail height / width
const THUMB_RATIO = 0.74
// The centered thumbnail is this much bigger
const CENTER_GROW = 0.14
// Corner radius of a thumbnail (px)
const THUMB_RADIUS = 10
// Shade of the thumbnails that are not centered, at p = 1
const SIDE_SHADE = 0.45

// Shrink of the full image into a thumbnail (ms), shorter when the finger already shrank it
export const SHRINK_MS = 240
export const SHRINK_DRAG_MS = 160
// The strip starts sliding a bit after the shrink starts (ms)
export const SLIDE_DELAY = 90
// Slide of the strip (index units): a lively spring with a small overshoot
export const SLIDE_SPRING = { stiffness: 190, damping: 19, mass: 1 }
// Back to the current item when a swipe is not far / fast enough
export const CANCEL_SPRING = { stiffness: 260, damping: 26, mass: 1 }
// Growth of the new thumbnail into the full image (ms), starts when the strip is this close to the target (index units)
export const EXPAND_MS = 300
export const EXPAND_AT = 0.5
// Decelerate curve (growth), shrink curve
export const EASE_OUT = Easing.bezier(0.22, 1, 0.36, 1)
export const SHRINK_EASING = Easing.inOut(Easing.cubic)

// Pan: px before the gesture starts (horizontal) or fails (vertical: scroll, sheet dragged down)
export const PAN_ACTIVATION = 12
// Finger distance (px) at which the image is fully shrunk
const SHRINK_DISTANCE = 120
// Movement kept past the first / last item
const END_RESISTANCE = 0.35
// Release: the velocity (px/s) projects the position this many seconds ahead
const FLING_PROJECTION = 0.12
// Max spring velocity at release (index units / s)
const MAX_VELOCITY = 8

// Sizes of the strip for its width (px)
export const stripGeometry = (width: number) => {
   const thumbWidth = width * THUMB_WIDTH
   return {
      width,
      thumbWidth,
      thumbHeight: thumbWidth * THUMB_RATIO,
      stride: width * THUMB_STRIDE,
      centerGrow: CENTER_GROW,
      radius: THUMB_RADIUS,
   }
}

// Sizes of the strip
export type StripGeometry = ReturnType<typeof stripGeometry>

// Linear interpolation (worklet)
export const lerp = (from: number, to: number, t: number) => {
   "worklet"
   return from + (to - from) * t
}

// Strip stride for a shrink progress: the full width at 0, the thumbnail stride at 1 (worklet)
const strideAt = (geometry: StripGeometry, shrink: number) => {
   "worklet"
   return lerp(geometry.width, geometry.stride, shrink)
}

// Finger moving (worklet): shrink progress (0 -> 1) and centered index for a horizontal translation from the item
// `from` (`last` = last index); nothing before the first / after the last item: the strip resists, unless it `loop`s
export const dragStrip = (geometry: StripGeometry, translationX: number, from: number, last: number, loop = false) => {
   "worklet"
   let distance = translationX
   if (!loop && ((from <= 0 && distance > 0) || (from >= last && distance < 0))) distance *= END_RESISTANCE
   const x = Math.min(1, Math.abs(distance) / SHRINK_DISTANCE)
   const shrink = 1 - (1 - x) * (1 - x)
   return { shrink, f: from - distance / strideAt(geometry, shrink) }
}

// Finger released (worklet): target index (nearest item after projecting the velocity, one item at most per swipe,
// `from` itself = back) and initial strip velocity v0 (index units / s); `shrink` = current shrink progress; with
// `loop`, the indexes are not bounded (the caller wraps them)
export const releaseStrip = (
   geometry: StripGeometry,
   translationX: number,
   velocityX: number,
   from: number,
   last: number,
   shrink: number,
   loop = false,
) => {
   "worklet"
   const towardEnd = !loop && ((from <= 0 && translationX > 0) || (from >= last && translationX < 0))
   const projected = from - (translationX + velocityX * FLING_PROJECTION) / geometry.stride
   const min = loop ? from - 1 : Math.max(0, from - 1)
   const max = loop ? from + 1 : Math.min(last, from + 1)
   const to = towardEnd ? from : clamp(Math.round(projected), min, max)
   const v0 = clamp(-velocityX / strideAt(geometry, shrink), -MAX_VELOCITY, MAX_VELOCITY)
   return { to, v0 }
}

// Style of the cell `index` (worklet), from its distance to the centered index `f`: full size (strip width x
// `fullHeight`), side by side one width apart at shrink 0; thumbnail of the strip, vertically centered on `centerY`,
// at shrink 1 (the centered one bigger). Off screen: not drawn
export const cellStyle = (
   geometry: StripGeometry,
   index: number,
   f: number,
   shrink: number,
   fullHeight: number,
   centerY: number,
) => {
   "worklet"
   const { width, thumbWidth, thumbHeight, stride, centerGrow, radius } = geometry
   const distance = index - f
   // 1 + grow when centered, 1 one stride away or more
   const grow = 1 + centerGrow * Math.max(0, 1 - Math.abs(distance))
   const thumbW = thumbWidth * grow
   const thumbH = thumbHeight * grow
   const cellWidth = lerp(width, thumbW, shrink)
   const x = lerp(distance * width, width / 2 + distance * stride - thumbW / 2, shrink)
   const y = lerp(0, centerY - thumbH / 2, shrink)
   return {
      width: cellWidth,
      height: lerp(fullHeight, thumbH, shrink),
      borderRadius: radius * shrink,
      opacity: x >= width || x + cellWidth <= 0 ? 0 : 1,
      transform: [{ translateX: x }, { translateY: y }],
   }
}

// Shade opacity of the cell `index` (worklet): side thumbnails are darker in the strip
export const sideShade = (index: number, f: number, shrink: number) => {
   "worklet"
   return shrink * (1 - Math.max(0, 1 - Math.abs(index - f))) * SIDE_SHADE
}
