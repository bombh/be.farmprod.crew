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
 * 3. once the block is out, the JS shows the new point in it (`shown`); close to the target, the new centered
 *    thumbnail grows back into the photo (p: 1 -> 0);
 * 4. when both are done, the block comes back up and its new lines come in from below one after the other, with a
 *    small bounce (inT).
 * The JS is told the target point as soon as the transition starts (`active`: progress bar, chevrons, photos window;
 * onIndexChange: map camera).
 * The tour loops: after the last point comes the first (and before the first, the last), with the same one-thumbnail
 * slide. So the strip position (f, `current`, `active`) is a "virtual" index that is not bounded, and the point it
 * shows is that index wrapped into the tour (`wrapIndex`).
 * With a finger on the sheet (gesture): the photo shrinks and the block goes down as the finger moves, the strip
 * follows the finger, and on release it snaps to the nearest point (velocity projected) or back.
 * Reduced motion: no filmstrip and no gesture, the point is swapped at once.
 * Sizes, timings and swipe maths of the strip are shared with the Works filmstrip (lib/filmstrip.ts).
 */

// Stable worklets and callbacks, latest callback, points shown by the transition
import { useCallback, useEffect, useMemo, useRef, useState } from "react"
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
// Shared filmstrip sizes, timings, curves and swipe maths
import {
   CANCEL_SPRING,
   dragStrip,
   EASE_OUT,
   EXPAND_AT,
   EXPAND_MS,
   PAN_ACTIVATION,
   releaseStrip,
   SHRINK_DRAG_MS,
   SHRINK_EASING,
   SHRINK_MS,
   SLIDE_DELAY,
   SLIDE_SPRING,
   stripGeometry,
} from "@/src/lib/filmstrip"

// Vertical center of the strip, as a fraction of the sheet height
const STRIP_CENTER = 0.46
// Accelerate curve (block leaving)
const EASE_IN = Easing.bezier(0.55, 0, 0.85, 0.35)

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
const LINES_IN_TOTAL = LINE_IN_DELAY + LINE_IN_STAGGER * (MAX_LINES - 1) + LINE_IN_MS

// Point of the tour (0 -> count - 1) at a virtual strip index (worklet)
export const wrapIndex = (index: number, count: number) => {
   "worklet"
   return ((index % count) + count) % count
}

// Geometry of the strip for the sheet size
const tourFilmGeometry = (width: number, height: number) => ({
   ...stripGeometry(width),
   height,
   centerY: height * STRIP_CENTER,
})

// Geometry type (props of the component)
export type TourFilmGeometry = ReturnType<typeof tourFilmGeometry>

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
   // JS: the transition goes to this point (map camera)
   onIndexChange?: (index: number) => void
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
   return useMemo(
      () =>
         Gesture.Pan()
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
               const drag = dragStrip(geometry, event.translationX, current.get(), lastIndex.get(), true)
               p.set(drag.shrink)
               f.set(drag.f)
               // The block goes down as the photo shrinks
               blockY.set(drag.shrink * (blockHeight.get() + DROP_MARGIN))
            })
            .onEnd((event) => {
               if (!dragging.get()) return
               dragging.set(0)
               const from = current.get()
               const { to, v0 } = releaseStrip(
                  geometry,
                  event.translationX,
                  event.velocityX,
                  from,
                  lastIndex.get(),
                  p.get(),
                  true,
               )
               if (to === from) cancel(v0)
               else commit(to, v0, true)
            }),
      [geometry, enabled, commit, cancel, busy, dragging, f, p, blockY, blockHeight, current, lastIndex],
   )
}

// See header
const useTourFilmstrip = ({ index, count, width, height, onIndexChange }: TourFilmstripOptions) => {
   // Strip geometry
   const geometry = useMemo(() => tourFilmGeometry(width, height), [width, height])
   // OS setting "reduce motion"
   const reduceMotion = useReducedMotion()

   // Centered point of the strip (fractional virtual index, see header)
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
   // Virtual index the strip goes to (current from the start of the transition), last index (read by the worklets)
   const current = useSharedValue(index)
   const lastIndex = useSharedValue(count - 1)
   // The thumbnail must grow when the strip gets close to the target
   const expandPending = useSharedValue(0)
   // Parts done before the block comes back: thumbnail growing + new point rendered in the block
   const partsDone = useSharedValue(0)

   // Virtual index the transition goes to (progress bar, chevrons, photos window) and point shown in the block
   const [active, setActive] = useState(index)
   const [shown, setShown] = useState(index)

   // Latest onIndexChange, called through a stable wrapper (the worklets keep the wrapper)
   const indexChange = useRef(onIndexChange)
   useEffect(() => {
      indexChange.current = onIndexChange
   })
   const activeJS = useCallback((to: number, point: number) => {
      setActive(to)
      indexChange.current?.(point)
   }, [])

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

      // Goes to the virtual index `to`: v0 = initial strip velocity, fromDrag = the finger already shrank the photo
      const commit = (to: number, v0: number, fromDrag: boolean) => {
         "worklet"
         const point = wrapIndex(to, lastIndex.get() + 1)
         busy.set(1)
         current.set(to)
         partsDone.set(0)
         scheduleOnRN(activeJS, to, point)

         // Reduced motion: no strip, the point is swapped at once (its render ends the transition)
         if (reduceMotion) {
            f.set(to)
            scheduleOnRN(setShown, point)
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
                     if (finished) scheduleOnRN(setShown, point)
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
      f,
      p,
      blockY,
      blockHeight,
      outT,
      inT,
      busy,
      current,
      lastIndex,
      expandPending,
      partsDone,
   ])

   // Near the target, the centered thumbnail grows back into the photo
   const { partDone } = worklets
   useAnimatedReaction(
      () => f.get(),
      (value) => {
         if (!expandPending.get() || Math.abs(current.get() - value) >= EXPAND_AT) return
         expandPending.set(0)
         p.set(withTiming(0, { duration: EXPAND_MS, easing: EASE_OUT }))
         partDone()
      },
   )

   // Previous / next buttons (JS), virtual index `to`: ignored while a transition runs or with a single point
   const goTo = useCallback(
      (to: number) => {
         if (busy.get() || count < 2) return
         // Taken now, so a second press in the same frame is ignored too
         busy.set(1)
         scheduleOnUI(worklets.commit, to, 0, false)
      },
      [count, busy, worklets],
   )

   // The new point is rendered in the block (hidden out of the sheet): it can come back
   const renderedShown = useRef(index)
   useEffect(() => {
      if (renderedShown.current === shown) return
      renderedShown.current = shown
      if (reduceMotion) busy.set(0)
      else scheduleOnUI(partDone)
   }, [shown, reduceMotion, busy, partDone])

   // Swipe on the sheet (see header); disabled with reduced motion or a single point
   const gesture = useTourPan({
      geometry,
      enabled: !reduceMotion && count > 1,
      values: { busy, dragging, f, p, blockY, blockHeight, current, lastIndex },
      commit: worklets.commit,
      cancel: worklets.cancel,
   })

   return { geometry, f, p, blockY, blockHeight, outT, inT, active, shown, goTo, gesture }
}

export default useTourFilmstrip
