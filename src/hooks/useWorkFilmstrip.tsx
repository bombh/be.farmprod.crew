/**
 * useWorkFilmstrip.tsx
 *
 * "Filmstrip" transition of the Work detail page (screens/WorkDetail.tsx) between a work and the previous / next one
 * of the Works list. Drawn by components/WorkFilmstrip.tsx with the shared values returned here.
 *
 * The motion, next (previous is the mirror):
 * 1. the header image shrinks into a thumbnail of a filmstrip where the neighbor works are visible (p: 0 -> 1), while
 *    the text of the work slides up and fades out (contentOut: 0 -> 1);
 * 2. the strip slides by one thumbnail with a spring (f, the centered work, as a fractional index of the list);
 * 3. close to the target, the new centered thumbnail grows back into the header (p: 1 -> 0), title strip included,
 *    and the text of the new work comes in from below (contentIn: 0 -> 1);
 * 4. the real header is shown again and the filmstrip hidden (same handoff as the zoom transition).
 * With a finger on the header (gesture): the header shrinks as the finger moves, the strip follows the finger
 * (resistance at the ends), and on release it snaps to the nearest work (velocity projected) or back.
 *
 * Everything runs on the UI thread (worklets); the JS thread is only told when to show the new work (onSwap, once the
 * old text is hidden, the page is then scrolled to the top) and when the transition is over (onEnd). The new text only
 * comes in once the page has rendered it (markSwapRendered), and the header is shown again once the growth of the
 * thumbnail, that render and the new header image are done (markHeaderDisplayed, from the image onDisplay: on Android
 * the image takes a few frames to decode, the strip must not go away before; HEADER_TIMEOUT if it never comes).
 * Reduced motion: no filmstrip and no gesture, the header and the text fade out and in.
 *
 * Geometry (thumbnail size, stride...) depends on the screen width: filmGeometry, shared with the component. Sizes,
 * timings and swipe maths of the strip are shared with the tour sheet filmstrip (lib/filmstrip.ts).
 */

import { useCallback, useEffect, useMemo, useRef } from "react" // Stable worklets and callbacks, latest callbacks
import { useWindowDimensions } from "react-native" // Screen width (geometry of the strip)
import { Gesture } from "react-native-gesture-handler" // Horizontal pan on the header
import type { GestureType } from "react-native-gesture-handler" // Type of the external gesture (iOS edge swipe)
// Reanimated: easing, cancel, scroll, reduced motion setting, scroll offset, reactions, styles, values, animations
import {
   cancelAnimation,
   Easing,
   useAnimatedReaction,
   useAnimatedStyle,
   useReducedMotion,
   useScrollOffset,
   useSharedValue,
   withDelay,
   withSpring,
   withTiming,
} from "react-native-reanimated"
import type { AnimatedRef, SharedValue } from "react-native-reanimated" // Types of the scroll view ref, values
import type Animated from "react-native-reanimated" // Type of Animated.ScrollView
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

// Text: out (ms), slide up (px); in (ms), slide from below (px)
const CONTENT_OUT_MS = 200
const CONTENT_OUT_OFFSET = 16
const CONTENT_IN_MS = 360
const CONTENT_IN_OFFSET = 22
// Reduced motion: fade out / in (ms)
const FADE_MS = 180
// The real header is shown, then the strip removed this many ms later (the header is painted by then)
const HANDOFF_DELAY = 80
// Longest wait (ms) for the new header image after the new work is rendered (slow or failed image)
const HEADER_TIMEOUT = 600

// Geometry of the strip for a screen width and a header height
export const filmGeometry = (width: number, headerHeight: number) => ({ ...stripGeometry(width), headerHeight })

// Geometry type (props of the component)
export type FilmGeometry = ReturnType<typeof filmGeometry>

// Options of the hook
interface FilmstripOptions {
   // Index of the shown work in the Works list, -1 when it is not in it
   index: number
   // Number of works loaded in the list
   count: number
   // Navigation allowed (the page is open and the work is in the list)
   enabled: boolean
   // Header image height
   headerHeight: number
   // Page scroll view (scrolled to the top under the strip)
   scrollRef: AnimatedRef<Animated.ScrollView>
   // iOS edge swipe-back of the zoom transition: the header pan waits for it to fail
   edgeGesture?: GestureType
   // JS: show the work at this index (the old text is hidden)
   onSwap: (index: number) => void
   // JS: the transition is over
   onEnd: () => void
}

// Shared values driven by the header pan
interface PanValues {
   busy: SharedValue<number>
   dragging: SharedValue<number>
   f: SharedValue<number>
   p: SharedValue<number>
   filmY: SharedValue<number>
   filmShown: SharedValue<number>
   headerHidden: SharedValue<number>
   contentOut: SharedValue<number>
   direction: SharedValue<number>
   current: SharedValue<number>
   lastIndex: SharedValue<number>
   scrollY: SharedValue<number>
}

// Horizontal pan on the header (a separate hook: it only receives the worklets, whose JS callbacks read refs, so the
// refs are not read during render). The strip follows the finger, then commit / cancel on release
const useFilmPan = ({
   geometry,
   enabled,
   edgeGesture,
   values,
   commit,
   cancel,
}: {
   geometry: FilmGeometry
   enabled: boolean
   edgeGesture?: GestureType
   values: PanValues
   commit: (to: number, v0: number, fromDrag: boolean) => void
   cancel: (v0: number) => void
}) => {
   const { busy, dragging, f, p, filmY, filmShown, headerHidden, contentOut, direction, current, lastIndex, scrollY } =
      values
   return useMemo(() => {
      const pan = Gesture.Pan()
         .enabled(enabled)
         .activeOffsetX([-PAN_ACTIVATION, PAN_ACTIVATION])
         .failOffsetY([-PAN_ACTIVATION, PAN_ACTIVATION])
         .onStart(() => {
            if (busy.get()) return
            busy.set(1)
            dragging.set(1)
            cancelAnimation(f)
            f.set(current.get())
            filmY.set(-scrollY.get())
            headerHidden.set(1)
            filmShown.set(1)
         })
         .onUpdate((event) => {
            if (!dragging.get()) return
            const drag = dragStrip(geometry, event.translationX, current.get(), lastIndex.get())
            p.set(drag.shrink)
            f.set(drag.f)
            contentOut.set(drag.shrink * 0.8)
            direction.set(event.translationX < 0 ? 1 : -1)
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
            )
            if (to === from) cancel(v0)
            else commit(to, v0, true)
         })
      return edgeGesture ? pan.requireExternalGestureToFail(edgeGesture) : pan
   }, [
      geometry,
      enabled,
      edgeGesture,
      commit,
      cancel,
      busy,
      dragging,
      f,
      p,
      filmY,
      filmShown,
      headerHidden,
      contentOut,
      direction,
      current,
      lastIndex,
      scrollY,
   ])
}

// See header
const useWorkFilmstrip = ({
   index,
   count,
   enabled,
   headerHeight,
   scrollRef,
   edgeGesture,
   onSwap,
   onEnd,
}: FilmstripOptions) => {
   // Screen width
   const { width } = useWindowDimensions()
   // Strip geometry
   const geometry = useMemo(() => filmGeometry(width, headerHeight), [width, headerHeight])
   // OS setting "reduce motion"
   const reduceMotion = useReducedMotion()
   // Page scroll offset (the strip starts where the header is)
   const scrollY = useScrollOffset(scrollRef)

   // Centered work of the strip (fractional index of the list)
   const f = useSharedValue(Math.max(0, index))
   // 0 = header, 1 = filmstrip
   const p = useSharedValue(0)
   // Vertical position of the strip (the header may be scrolled), animated to 0
   const filmY = useSharedValue(0)
   // Strip visible (1) or not (0)
   const filmShown = useSharedValue(0)
   // Real header hidden (1) while the strip replaces it
   const headerHidden = useSharedValue(0)
   // Old text leaving (0 -> 1) and new text arriving (0 -> 1)
   const contentOut = useSharedValue(0)
   const contentIn = useSharedValue(1)
   // 1 = next (text leaves upward, comes from below), -1 = previous
   const direction = useSharedValue(1)
   // A transition or a swipe is running
   const busy = useSharedValue(0)
   // A finger drives the strip
   const dragging = useSharedValue(0)
   // Index the strip goes to
   const target = useSharedValue(0)
   // The thumbnail must grow when the strip gets close to the target
   const expandPending = useSharedValue(0)
   // Parts done before the handoff: thumbnail grown + new work rendered + new header image displayed
   const partsDone = useSharedValue(0)
   // Current index and last index, read by the worklets
   const current = useSharedValue(Math.max(0, index))
   const lastIndex = useSharedValue(count - 1)

   // The new header image is awaited (set at the swap), and the timer that stops waiting for it
   const headerPending = useRef(false)
   const headerTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
   useEffect(() => () => clearTimeout(headerTimer.current), [])

   // Latest JS callbacks, called through stable wrappers (the worklets keep the wrappers)
   const callbacks = useRef({ onSwap, onEnd })
   useEffect(() => {
      callbacks.current = { onSwap, onEnd }
   })
   // Stable wrapper of onSwap: the page goes back to the top (its text is hidden), then the new work is shown
   const swapJS = useCallback(
      (next: number) => {
         scrollRef.current?.scrollTo({ y: 0, animated: false })
         // From now on, the header image that gets displayed is the new one
         headerPending.current = true
         callbacks.current.onSwap(next)
      },
      [scrollRef],
   )
   // Stable wrapper of onEnd
   const endJS = useCallback(() => callbacks.current.onEnd(), [])

   // The list or the shown work changed: keep the worklets in sync (the strip itself only when nothing runs)
   useEffect(() => {
      current.set(Math.max(0, index))
      lastIndex.set(count - 1)
      if (!busy.get()) f.set(Math.max(0, index))
   }, [index, count, current, lastIndex, busy, f])

   // Transitions (worklets), built once
   const worklets = useMemo(() => {
      // End: shows the real header, removes the strip once the header is painted
      const finish = (notify: boolean) => {
         "worklet"
         headerHidden.set(0)
         filmShown.set(
            withDelay(
               HANDOFF_DELAY,
               withTiming(0, { duration: 0 }, () => {
                  busy.set(0)
               }),
            ),
         )
         if (notify) scheduleOnRN(endJS)
      }

      // One part of the end is done (thumbnail grown, new work rendered); both: finish
      const partDone = () => {
         "worklet"
         partsDone.set(partsDone.get() + 1)
         if (partsDone.get() === 3) finish(true)
      }

      // Goes to the work at index `to`: v0 = initial strip velocity, fromDrag = the finger already shrank the header
      const commit = (to: number, v0: number, fromDrag: boolean) => {
         "worklet"
         busy.set(1)
         target.set(to)
         partsDone.set(0)
         direction.set(to > current.get() ? 1 : -1)

         // Reduced motion: header and text fade out, swap, fade in (no strip)
         if (reduceMotion) {
            partsDone.set(1)
            f.set(to)
            contentOut.set(
               withTiming(1, { duration: FADE_MS }, (finished) => {
                  if (!finished) return
                  scheduleOnRN(swapJS, to)
               }),
            )
            return
         }

         // The strip starts exactly where the header is
         if (!fromDrag) {
            filmY.set(-scrollY.get())
            headerHidden.set(1)
            filmShown.set(1)
         }
         filmY.set(withTiming(0, { duration: SHRINK_MS, easing: SHRINK_EASING }))
         p.set(withTiming(1, { duration: fromDrag ? SHRINK_DRAG_MS : SHRINK_MS, easing: SHRINK_EASING }))
         // Old text leaves; once hidden: page back to the top, the JS shows the new work
         contentOut.set(
            withTiming(1, { duration: CONTENT_OUT_MS, easing: Easing.inOut(Easing.quad) }, (finished) => {
               if (!finished) return
               scheduleOnRN(swapJS, to)
            }),
         )
         // Strip slides (the reaction below starts the growth near the target)
         expandPending.set(1)
         f.set(withDelay(fromDrag ? 0 : SLIDE_DELAY, withSpring(to, { ...SLIDE_SPRING, velocity: v0 })))
      }

      // Swipe not far / fast enough: back to the current work
      const cancel = (v0: number) => {
         "worklet"
         f.set(withSpring(current.get(), { ...CANCEL_SPRING, velocity: v0 }))
         contentOut.set(withTiming(0, { duration: CONTENT_OUT_MS, easing: Easing.out(Easing.cubic) }))
         p.set(
            withTiming(0, { duration: EXPAND_MS, easing: EASE_OUT }, (finished) => {
               if (finished) finish(false)
            }),
         )
      }

      return { commit, cancel, partDone }
   }, [
      reduceMotion,
      scrollY,
      swapJS,
      endJS,
      f,
      p,
      filmY,
      filmShown,
      headerHidden,
      contentOut,
      direction,
      busy,
      target,
      expandPending,
      partsDone,
      current,
   ])

   // Near the target, the centered thumbnail grows back into the header
   const { partDone } = worklets
   useAnimatedReaction(
      () => f.get(),
      (value) => {
         if (!expandPending.get() || Math.abs(target.get() - value) >= EXPAND_AT) return
         expandPending.set(0)
         p.set(
            withTiming(0, { duration: EXPAND_MS, easing: EASE_OUT }, (finished) => {
               if (finished) partDone()
            }),
         )
      },
   )

   // Previous / next buttons (JS): ignored while a transition runs or out of the list
   const goTo = useCallback(
      (to: number) => {
         if (!enabled || busy.get() || to < 0 || to >= count || to === index) return
         // Taken now, so a second press in the same frame is ignored too
         busy.set(1)
         scheduleOnUI(worklets.commit, to, 0, false)
      },
      [enabled, count, index, busy, worklets],
   )

   // JS: the new header image is displayed (or HEADER_TIMEOUT passed), the strip can go away; ignored outside a swap
   const markHeaderDisplayed = useCallback(() => {
      if (!headerPending.current) return
      headerPending.current = false
      clearTimeout(headerTimer.current)
      scheduleOnUI(partDone)
   }, [partDone])

   // JS: the new work is rendered, its text can come in (the header image has HEADER_TIMEOUT to show up)
   const markSwapRendered = useCallback(() => {
      contentOut.set(0)
      contentIn.set(0)
      contentIn.set(
         withTiming(1, {
            duration: reduceMotion ? FADE_MS : CONTENT_IN_MS,
            easing: Easing.out(Easing.cubic),
         }),
      )
      scheduleOnUI(partDone)
      clearTimeout(headerTimer.current)
      headerTimer.current = setTimeout(markHeaderDisplayed, HEADER_TIMEOUT)
   }, [contentOut, contentIn, reduceMotion, partDone, markHeaderDisplayed])

   // JS: a transition or a swipe is running
   const isBusy = useCallback(() => busy.get() === 1, [busy])

   // Swipe on the header (see header comment); disabled with reduced motion
   const gesture = useFilmPan({
      geometry,
      enabled: enabled && !reduceMotion,
      edgeGesture,
      values: {
         busy,
         dragging,
         f,
         p,
         filmY,
         filmShown,
         headerHidden,
         contentOut,
         direction,
         current,
         lastIndex,
         scrollY,
      },
      commit: worklets.commit,
      cancel: worklets.cancel,
   })

   // Real header: hidden under the strip; with reduced motion it fades with the text
   const headerStyle = useAnimatedStyle(() => ({
      opacity: (1 - headerHidden.get()) * (reduceMotion ? (1 - contentOut.get()) * contentIn.get() : 1),
   }))

   // Text of the work (chips, excerpt, content): old one up and out, new one in from below (reversed for previous)
   const contentStyle = useAnimatedStyle(() => {
      const out = contentOut.get()
      const arrival = contentIn.get()
      const dir = direction.get()
      return {
         opacity: (1 - out) * arrival,
         transform: [
            {
               translateY: reduceMotion ? 0 : -dir * CONTENT_OUT_OFFSET * out + dir * CONTENT_IN_OFFSET * (1 - arrival),
            },
         ],
      }
   })

   return {
      // The filmstrip can be drawn (navigation allowed)
      isReady: enabled,
      geometry,
      f,
      p,
      filmY,
      filmShown,
      goTo,
      gesture,
      markSwapRendered,
      markHeaderDisplayed,
      isBusy,
      headerStyle,
      contentStyle,
   }
}

export default useWorkFilmstrip
