/**
 * useTourFilmstrip.tsx
 *
 * Previous / next transition of the tour point sheet (components/map/MapModal.tsx), "Pellicule cascade": the photo
 * moves like the Works filmstrip (hooks/useWorkFilmstrip.tsx), and the black text block leaves and comes back.
 * Drawn by components/map/TourFilmstrip.tsx (photos) and MapModal (block, lines) with the shared values returned here.
 *
 * The motion, next (previous is the mirror for the photos):
 * 1. the photo shrinks into a thumbnail of a filmstrip where the neighbor points are visible (p: 0 -> 1), the lines
 *    of the black block leave upward one after the other (outT), then the block slides down out of the sheet (blockY);
 * 2. the strip slides by one thumbnail with a spring (f, the centered point, as a fractional index of the tour);
 * 3. once the block is out, the JS shows the new point in it (onSwap); close to the target, the new centered thumbnail
 *    grows back into the photo (p: 1 -> 0);
 * 4. when both are done, the block comes back up and its new lines come in from below one after the other, with a
 *    small bounce (inT).
 * The JS is told the target point as soon as the transition starts (onActive: map camera, progress bar, chevrons).
 * With a finger on the sheet (gesture): the photo shrinks and the block goes down as the finger moves, the strip
 * follows the finger (resistance at the ends), and on release it snaps to the nearest point (velocity projected)
 * or back.
 * Reduced motion: no filmstrip and no gesture, the point is swapped at once.
 */

import { useCallback, useEffect, useMemo, useRef } from "react" // Stable worklets and callbacks, latest callbacks
import { Gesture } from "react-native-gesture-handler" // Horizontal pan on the sheet
// Reanimated: easing, cancel, reduced motion setting, reactions, values, animations
import {
   cancelAnimation,
   Easing,
   useAnimatedReaction,
   useReducedMotion,
   useSharedValue,
   withDelay,
   withSpring,
   withTiming,
} from "react-native-reanimated"
import type { SharedValue } from "react-native-reanimated" // Types of the shared values
import { scheduleOnRN, scheduleOnUI } from "react-native-worklets" // UI thread <-> JS thread calls

// Thumbnail width, as a fraction of the sheet width
const THUMB_WIDTH = 0.4
// Distance between two thumbnails, as a fraction of the sheet width
const THUMB_STRIDE = 0.46
// Thumbnail height / width
const THUMB_RATIO = 0.74
// The centered thumbnail is this much bigger
const CENTER_GROW = 0.14
// Corner radius of a thumbnail (px)
const THUMB_RADIUS = 10
// Vertical center of the strip, as a fraction of the sheet height
const STRIP_CENTER = 0.46

// Shrink of the photo (ms), shorter when the finger already shrank it
const SHRINK_MS = 240
const SHRINK_DRAG_MS = 160
// The strip starts sliding a bit after the shrink starts (ms)
const SLIDE_DELAY = 90
// Slide of the strip (index units): a lively spring with a small overshoot
const SLIDE_SPRING = { stiffness: 190, damping: 19, mass: 1 }
// Back to the current point when a swipe is not far / fast enough
const CANCEL_SPRING = { stiffness: 260, damping: 26, mass: 1 }
// Growth of the new thumbnail into the photo (ms), starts when the strip is this close to the target (index units)
const EXPAND_MS = 300
const EXPAND_AT = 0.5
// Decelerate curve (growth, block coming back), accelerate curve (block leaving)
const EASE_OUT = Easing.bezier(0.22, 1, 0.36, 1)
const EASE_IN = Easing.bezier(0.55, 0, 0.85, 0.35)
const SHRINK_EASING = Easing.inOut(Easing.cubic)

// Black block: leaves after this delay (ms), in this time (button / finger), comes back in this time
const DROP_DELAY = 90
const DROP_MS = 230
const DROP_DRAG_MS = 160
const RISE_DELAY = 60
const RISE_MS = 460
// The block goes this far below its own height (px), so its rounded top is out of the sheet too
const DROP_MARGIN = 24

// Lines of the block (logo, name, place, comment, distance): out upward one after the other, in from below
export const LINE_OUT_MS = 110
export const LINE_OUT_STAGGER = 40
export const LINE_OUT_OFFSET = 14
export const LINE_IN_DELAY = 70
export const LINE_IN_MS = 360
export const LINE_IN_STAGGER = 50
export const LINE_IN_OFFSET = 26
// Most lines a block has
const MAX_LINES = 5
// Whole timelines of the lines (ms)
const LINES_OUT_TOTAL = LINE_OUT_STAGGER * (MAX_LINES - 1) + LINE_OUT_MS
export const LINES_IN_TOTAL = LINE_IN_DELAY + LINE_IN_STAGGER * (MAX_LINES - 1) + LINE_IN_MS

// Pan: px before the gesture starts (horizontal) or fails (vertical: the sheet is dragged down)
export const PAN_ACTIVATION = 12
// Finger distance (px) at which the photo is fully shrunk
const SHRINK_DISTANCE = 120
// Movement kept past the first / last point
const END_RESISTANCE = 0.35
// Release: the velocity (px/s) projects the position this many seconds ahead
const FLING_PROJECTION = 0.12
// Max spring velocity at release (index units / s)
const MAX_VELOCITY = 8

// Geometry of the strip for the sheet size
export const tourFilmGeometry = (width: number, height: number) => {
   const thumbWidth = width * THUMB_WIDTH
   return {
      width,
      height,
      thumbWidth,
      thumbHeight: thumbWidth * THUMB_RATIO,
      stride: width * THUMB_STRIDE,
      centerGrow: CENTER_GROW,
      radius: THUMB_RADIUS,
      centerY: height * STRIP_CENTER,
   }
}

// Geometry type (props of the component)
export type TourFilmGeometry = ReturnType<typeof tourFilmGeometry>

// Linear interpolation (worklet)
const lerp = (from: number, to: number, t: number) => {
   "worklet"
   return from + (to - from) * t
}

// Clamps a number (worklet)
const clamp = (value: number, min: number, max: number) => {
   "worklet"
   return Math.min(max, Math.max(min, value))
}

// Linear timing of a timeline value (ms units)
const timeline = (to: number) => {
   "worklet"
   return withTiming(to, { duration: to, easing: Easing.linear })
}

// Options of the hook
interface TourFilmstripOptions {
   // Index of the point shown when the sheet opens
   index: number
   // Number of points of the tour
   count: number
   // Sheet content size
   width: number
   height: number
   // JS: the transition goes to this point (map camera, progress bar, chevrons)
   onActive: (index: number) => void
   // JS: show this point in the block (it is out of the sheet)
   onSwap: (index: number) => void
}

// Shared values driven by the pan
interface PanValues {
   busy: SharedValue<number>
   dragging: SharedValue<number>
   f: SharedValue<number>
   p: SharedValue<number>
   blockY: SharedValue<number>
   blockHeight: SharedValue<number>
   current: SharedValue<number>
   lastIndex: SharedValue<number>
}

// Horizontal pan on the sheet (a separate hook: it only receives the worklets, whose JS callbacks read refs, so the
// refs are not read during render). The strip and the block follow the finger, then commit / cancel on release
const useTourPan = ({
   geometry,
   enabled,
   values,
   commit,
   cancel,
}: {
   geometry: TourFilmGeometry
   enabled: boolean
   values: PanValues
   commit: (to: number, v0: number, fromDrag: boolean) => void
   cancel: (v0: number) => void
}) => {
   const { busy, dragging, f, p, blockY, blockHeight, current, lastIndex } = values
   return useMemo(() => {
      const { width, stride } = geometry
      // Strip stride for a shrink progress: a full sheet width at 0, the thumbnail stride at 1
      const strideAt = (shrink: number) => {
         "worklet"
         return lerp(width, stride, shrink)
      }
      return Gesture.Pan()
         .enabled(enabled)
         .activeOffsetX([-PAN_ACTIVATION, PAN_ACTIVATION])
         .failOffsetY([-PAN_ACTIVATION, PAN_ACTIVATION])
         .onStart(() => {
            if (busy.get()) return
            busy.set(1)
            dragging.set(1)
            cancelAnimation(f)
            cancelAnimation(blockY)
            f.set(current.get())
         })
         .onUpdate((event) => {
            if (!dragging.get()) return
            const from = current.get()
            let distance = event.translationX
            // Nothing before the first / after the last point: the strip resists
            if ((from <= 0 && distance > 0) || (from >= lastIndex.get() && distance < 0)) distance *= END_RESISTANCE
            const x = Math.min(1, Math.abs(distance) / SHRINK_DISTANCE)
            const shrink = 1 - (1 - x) * (1 - x)
            p.set(shrink)
            f.set(from - distance / strideAt(shrink))
            // The block goes down as the photo shrinks
            blockY.set(shrink * (blockHeight.get() + DROP_MARGIN))
         })
         .onEnd((event) => {
            if (!dragging.get()) return
            dragging.set(0)
            const from = current.get()
            const towardEnd =
               (from <= 0 && event.translationX > 0) || (from >= lastIndex.get() && event.translationX < 0)
            // Nearest point after projecting the velocity, one point at most per swipe
            const projected = from - (event.translationX + event.velocityX * FLING_PROJECTION) / stride
            const to = towardEnd
               ? from
               : clamp(Math.round(projected), Math.max(0, from - 1), Math.min(lastIndex.get(), from + 1))
            const v0 = clamp(-event.velocityX / strideAt(p.get()), -MAX_VELOCITY, MAX_VELOCITY)
            if (to === from) cancel(v0)
            else commit(to, v0, true)
         })
   }, [geometry, enabled, commit, cancel, busy, dragging, f, p, blockY, blockHeight, current, lastIndex])
}

// See header
const useTourFilmstrip = ({ index, count, width, height, onActive, onSwap }: TourFilmstripOptions) => {
   // Strip geometry
   const geometry = useMemo(() => tourFilmGeometry(width, height), [width, height])
   // OS setting "reduce motion"
   const reduceMotion = useReducedMotion()

   // Centered point of the strip (fractional index of the tour)
   const f = useSharedValue(index)
   // 0 = full photo, 1 = filmstrip
   const p = useSharedValue(0)
   // Black block: offset below its place (px) and its height (onLayout)
   const blockY = useSharedValue(0)
   const blockHeight = useSharedValue(0)
   // Lines of the block: leaving timeline (0 = shown) and arriving timeline (LINES_IN_TOTAL = shown), in ms
   const outT = useSharedValue(0)
   const inT = useSharedValue(LINES_IN_TOTAL)
   // A transition or a swipe is running
   const busy = useSharedValue(0)
   // A finger drives the strip
   const dragging = useSharedValue(0)
   // Point the strip goes to, current point, last index (read by the worklets)
   const target = useSharedValue(index)
   const current = useSharedValue(index)
   const lastIndex = useSharedValue(count - 1)
   // The thumbnail must grow when the strip gets close to the target
   const expandPending = useSharedValue(0)
   // Parts done before the block comes back: thumbnail growing + new point rendered in the block
   const partsDone = useSharedValue(0)

   // Latest JS callbacks, called through stable wrappers (the worklets keep the wrappers)
   const callbacks = useRef({ onActive, onSwap })
   useEffect(() => {
      callbacks.current = { onActive, onSwap }
   })
   const activeJS = useCallback((to: number) => callbacks.current.onActive(to), [])
   const swapJS = useCallback((to: number) => callbacks.current.onSwap(to), [])

   // The tour changed: keep the worklets in sync
   useEffect(() => {
      lastIndex.set(count - 1)
   }, [count, lastIndex])

   // Transitions (worklets), built once
   const worklets = useMemo(() => {
      // Block back up, new lines in from below; the transition is over (the block keeps rising)
      const rise = () => {
         "worklet"
         blockY.set(blockHeight.get() + DROP_MARGIN)
         blockY.set(withDelay(RISE_DELAY, withTiming(0, { duration: RISE_MS, easing: EASE_OUT })))
         outT.set(0)
         inT.set(0)
         inT.set(withDelay(RISE_DELAY, timeline(LINES_IN_TOTAL)))
         busy.set(0)
      }

      // One part is done (thumbnail growing, new point rendered); both: the block comes back
      const partDone = () => {
         "worklet"
         partsDone.set(partsDone.get() + 1)
         if (partsDone.get() === 2) rise()
      }

      // Goes to the point at index `to`: v0 = initial strip velocity, fromDrag = the finger already shrank the photo
      const commit = (to: number, v0: number, fromDrag: boolean) => {
         "worklet"
         busy.set(1)
         target.set(to)
         current.set(to)
         partsDone.set(0)
         scheduleOnRN(activeJS, to)

         // Reduced motion: no strip, the point is swapped at once (markSwapRendered ends it)
         if (reduceMotion) {
            f.set(to)
            scheduleOnRN(swapJS, to)
            return
         }

         p.set(withTiming(1, { duration: fromDrag ? SHRINK_DRAG_MS : SHRINK_MS, easing: SHRINK_EASING }))
         // Lines leave upward, then the block goes down; once out: the JS shows the new point
         outT.set(timeline(LINES_OUT_TOTAL))
         blockY.set(
            withDelay(
               fromDrag ? 0 : DROP_DELAY,
               withTiming(
                  blockHeight.get() + DROP_MARGIN,
                  { duration: fromDrag ? DROP_DRAG_MS : DROP_MS, easing: EASE_IN },
                  (finished) => {
                     if (finished) scheduleOnRN(swapJS, to)
                  },
               ),
            ),
         )
         // Strip slides (the reaction below starts the growth near the target)
         expandPending.set(1)
         f.set(withDelay(fromDrag ? 0 : SLIDE_DELAY, withSpring(to, { ...SLIDE_SPRING, velocity: v0 })))
      }

      // Swipe not far / fast enough: back to the current point, the block back up with the same text
      const cancel = (v0: number) => {
         "worklet"
         f.set(withSpring(current.get(), { ...CANCEL_SPRING, velocity: v0 }))
         blockY.set(withTiming(0, { duration: EXPAND_MS, easing: EASE_OUT }))
         p.set(
            withTiming(0, { duration: EXPAND_MS, easing: EASE_OUT }, (finished) => {
               if (finished) busy.set(0)
            }),
         )
      }

      return { commit, cancel, partDone }
   }, [
      reduceMotion,
      activeJS,
      swapJS,
      f,
      p,
      blockY,
      blockHeight,
      outT,
      inT,
      busy,
      target,
      current,
      expandPending,
      partsDone,
   ])

   // Near the target, the centered thumbnail grows back into the photo
   useAnimatedReaction(
      () => f.get(),
      (value) => {
         if (!expandPending.get() || Math.abs(target.get() - value) >= EXPAND_AT) return
         expandPending.set(0)
         p.set(withTiming(0, { duration: EXPAND_MS, easing: EASE_OUT }))
         worklets.partDone()
      },
   )

   // Previous / next buttons (JS): ignored while a transition runs or out of the tour
   const goTo = useCallback(
      (to: number) => {
         if (busy.get() || to < 0 || to >= count) return
         // Taken now, so a second press in the same frame is ignored too
         busy.set(1)
         scheduleOnUI(worklets.commit, to, 0, false)
      },
      [count, busy, worklets],
   )

   // JS: the new point is rendered in the block, the block can come back
   const markSwapRendered = useCallback(() => {
      if (reduceMotion) {
         busy.set(0)
         return
      }
      scheduleOnUI(worklets.partDone)
   }, [reduceMotion, busy, worklets])

   // Swipe on the sheet (see header); disabled with reduced motion or a single point
   const gesture = useTourPan({
      geometry,
      enabled: !reduceMotion && count > 1,
      values: { busy, dragging, f, p, blockY, blockHeight, current, lastIndex },
      commit: worklets.commit,
      cancel: worklets.cancel,
   })

   return { geometry, f, p, blockY, blockHeight, outT, inT, goTo, gesture, markSwapRendered }
}

export default useTourFilmstrip
