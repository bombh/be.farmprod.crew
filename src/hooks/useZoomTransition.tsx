/**
 * useZoomTransition.tsx
 *
 * Zoom transition between a Works list thumbnail and the Work detail header image. Everything is animated in JS with
 * Reanimated (UI thread shared values); no native shared-element transition is involved.
 *
 * Used by: components/WorkCard.tsx (calls `measureZoomSource` on press, hides its image while covered, reads
 * `zoomSourceKey`), app/(drawer)/works/_layout.tsx (`zoomDetailScreenOptions`), screens/WorkDetail.tsx (calls the
 * hook and applies the returned styles / refs) and components/app/ZoomImage.tsx (the flying image + title strip).
 *
 * How it works:
 * - The source rect is measured on press (measureZoomSource) and passed as route params (zoomX / zoomY / zoomW /
 *   zoomH, plus chipsX... for the chips of the card). Params are strings, `toRect` parses them back.
 * - The detail screen is presented as a native "transparentModal" without native animation (zoomDetailScreenOptions,
 *   used in works/_layout.tsx), so the Works list stays mounted and visible underneath.
 * - The detail screen draws its own white background (backgroundStyle) and fades it in/out, so the list is visible
 *   behind the image while it grows (forward) and shrinks (reverse).
 * - The card chips move the same way to their place under the header (chipsOverlayStyle), and back.
 * - <ZoomImage /> is animated from the source rect to the header rect, and back, its title strip growing from the card
 *   size to the header size (progress, with a small spring bounce).
 * - Opening (onRootLayout): measure root, then animate x / y / width / height of the overlay to the header rect. When
 *   both the image (timing) and the title (spring) have finished, the real header is shown and the overlay removed.
 * - goBack() (back button, Android hardware back) plays the reverse animation, then pops the screen. Before it,
 *   `options.prepareClose` may give another card to go back to (the detail page showed another work with its
 *   previous / next buttons), or cancel the close (a transition is running).
 * - iOS: a modal has no native swipe-back, so an edge swipe is re-implemented with Gesture Handler
 *   (swipeGesture + swipeStyle): the screen follows the finger and the list is visible behind it.
 * - The source card hides its image (zoomSourceKey) while the overlay covers it, for a seamless handoff.
 * - Without a source rect (deep link, card off screen) the screen simply fades in / out.
 * - Android: once the opening is done the Works list underneath is hidden (zoomListHidden, read by the list), and shown
 *   again as soon as a close starts (goBack, chip flight: revealList, unmount). While the list was drawn under this
 *   transparent modal, Android stopped drawing the detail page: blank header image, blank page after a long scroll.
 *
 * Everything is disabled with ENABLE_ZOOM_TRANSITION = false (src/constants/features.ts).
 *
 * Hook signature: useZoomTransition(params, headerHeight, chipsTop, options)
 * - params: the route params of the detail screen; headerHeight: target height of the header image;
 *   chipsTop: top of the detail chips row (the chips overlay goes from the card chips to there);
 *   options.prepareClose: see goBack above
 * Returns the flags (active, enabled, chipsEnabled, isContentReady, isHeaderShown), refs (rootRef, headerRef, chipsRef), handlers
 * (goBack, onRootLayout, swipeGesture), `progress` (0 card -> 1 header) and the animated styles, which are undefined
 * when the matching part is disabled so they can be spread safely.
 */

// Memoized handlers, effects, refs, content-ready state
import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import type { RefObject } from "react" // Type of a view ref parameter
import type { NativeStackNavigationOptions } from "expo-router" // Type of the detail screen options
import { BackHandler, Dimensions, Platform } from "react-native" // Android hardware back, window size, iOS-only swipe
import type { HostInstance } from "react-native" // Native view ref type (measureInWindow)
// Run an effect only while the screen is focused; navigation.goBack()
import { useFocusEffect, useNavigation } from "expo-router"
import { Gesture } from "react-native-gesture-handler" // Pan gesture of the iOS edge swipe-back
// Reanimated: easing curve, module-level shared value, animated styles, shared values, timing / spring animations
import {
   Easing,
   makeMutable,
   useAnimatedStyle,
   useSharedValue,
   withDelay,
   withSpring,
   withTiming,
} from "react-native-reanimated"
// Type of the swipe shared value parameter
import type { SharedValue } from "react-native-reanimated"
import { scheduleOnRN } from "react-native-worklets" // Calls JS functions from worklets / animation callbacks
import { ENABLE_ZOOM_TRANSITION } from "@/src/constants" // Feature flag

// A measured rectangle in window coordinates
interface Rect {
   // Left
   x: number
   // Top
   y: number
   // Width
   width: number
   // Height
   height: number
}

// Route params read by the hook (strings): id of the card, and the measured rects of its image and chips
interface ZoomParams {
   // Id of the work (the source card key)
   id?: string
   // Card image rect: left
   zoomX?: string
   // Card image rect: top
   zoomY?: string
   // Card image rect: width
   zoomW?: string
   // Card image rect: height
   zoomH?: string
   // Card chips rect: left
   chipsX?: string
   // Card chips rect: top
   chipsY?: string
   // Card chips rect: width
   chipsW?: string
   // Card chips rect: height
   chipsH?: string
}

// New target of the reverse zoom, given by options.prepareClose: the card of another work
export interface ZoomRetarget {
   // Id of the work whose card is the new target
   id: string
   // Its measured rects, in the route params format ({} when the card cannot be measured: fade out instead)
   rects: Record<string, number>
}

// Options of the hook
interface ZoomOptions {
   // Called when a close starts: a new target, null to keep the card the screen was opened from, false to cancel
   prepareClose?: () => Promise<ZoomRetarget | null | false>
}

// Duration of the zoom image / chips / background animations (ms)
const DURATION = 400
// Duration of the plain fades used when there is no source rect (ms)
const FADE_DURATION = 250
// Same "emphasized decelerate" curve as the other transitions
const EASING = Easing.bezier(0.2, 0, 0, 1)
// Detail content slides up by this many px while it fades in
const CONTENT_OFFSET = 24
// Opening: the title strip follows a spring (~20% overshoot) while the image keeps the bezier (small elastic bounce)
// Reanimated spring config of the title strip
const TITLE_SPRING = { damping: 17, stiffness: 340, mass: 1 }

// iOS edge swipe (replaces the native swipe-back, unavailable on modals)
// The edge swipe only exists on iOS
const SWIPE_ENABLED = Platform.OS === "ios"
// Width (px) of the left screen edge that starts the swipe
const SWIPE_EDGE = 30
// Fraction of the screen width past which a release closes the screen
const SWIPE_DISTANCE = 0.35
// Release velocity (px/s) that closes the screen even when short
const SWIPE_VELOCITY = 800
// Duration of the swipe close / cancel animation (ms)
const SWIPE_DURATION = 220

// Stack.Screen options of a detail screen opened with the zoom transition (works/detail):
// a transparent modal so the list stays rendered underneath, all the animations being done in JS
// undefined when the feature is disabled (default stack options then apply)
export const zoomDetailScreenOptions = ENABLE_ZOOM_TRANSITION
   ? ({
        presentation: "transparentModal",
        animation: "none",
        contentStyle: { backgroundColor: "transparent" },
     } satisfies NativeStackNavigationOptions)
   : undefined

// Key of the card currently covered by the zoom overlay (read by WorkCard to hide its image)
// Module-level shared value: id of the covered card, null when none
export const zoomSourceKey = makeMutable<string | null>(null)

// Android: true while an opened detail covers the Works list, which is then hidden (see header)
export const zoomListHidden = makeMutable(false)
// Only Android needs it (iOS draws both screens fine, and its swipe-back shows the list)
const HIDE_LIST = Platform.OS === "android"

// Measure a view in window coordinates and return route params (numbers): {prefix}X, {prefix}Y, {prefix}W, {prefix}H
// prefix names the params; resolves {} (no zoom) when the feature is off or the view cannot be measured
export const measureZoomSource = (ref: RefObject<HostInstance | null>, prefix = "zoom") => {
   return new Promise<Record<string, number>>((resolve) => {
      if (!ENABLE_ZOOM_TRANSITION || !ref?.current?.measureInWindow) return resolve({})
      ref.current.measureInWindow((x, y, width, height) => {
         if (!width || !height) return resolve({})
         resolve({ [`${prefix}X`]: x, [`${prefix}Y`]: y, [`${prefix}W`]: width, [`${prefix}H`]: height })
      })
   })
}

// Parses {prefix}X/Y/W/H params (strings from the route, numbers from a retarget) into a Rect; null when any is
// missing / invalid or the size is 0
const toRect = (params: Record<string, string | number | undefined> | undefined, prefix = "zoom") => {
   const rect = {
      // Missing params give NaN, rejected by the isFinite check below
      x: parseFloat(String(params?.[`${prefix}X`])),
      y: parseFloat(String(params?.[`${prefix}Y`])),
      width: parseFloat(String(params?.[`${prefix}W`])),
      height: parseFloat(String(params?.[`${prefix}H`])),
   }
   const isValid = Object.values(rect).every((v) => Number.isFinite(v)) && rect.width > 0 && rect.height > 0
   return isValid ? rect : null
}

// True when the rect is at least partly visible vertically (otherwise zooming back to it would look wrong)
const isOnScreen = (rect: Rect) => {
   const { height } = Dimensions.get("window")
   return rect.y + rect.height > 0 && rect.y < height
}

// Resolves after the next frame (lets the card repaint before the screen is popped)
const nextFrame = () => new Promise((resolve) => requestAnimationFrame(resolve))

// iOS edge swipe-back gesture (a hook: it only receives markClosing, which writes a ref, so it is not read during
// render)
// Pan gesture of the iOS swipe-back. active: gesture enabled; swipeX: screen offset; markClosing: flags the closing
// (JS); leave: pops the screen
const useSwipeGesture = (active: boolean, swipeX: SharedValue<number>, markClosing: () => void, leave: () => void) =>
   useMemo(() => {
      const screenWidth = Dimensions.get("window").width
      // The callbacks below run on the UI thread: onUpdate makes the screen follow the finger to the right only;
      // onEnd closes when dragged far / fast enough (slide out, then leave), otherwise springs back to 0
      return Gesture.Pan()
         .enabled(active && SWIPE_ENABLED)
         .hitSlop({ left: 0, width: SWIPE_EDGE })
         .activeOffsetX(10)
         .failOffsetY([-20, 20])
         .onUpdate((e) => {
            swipeX.set(Math.max(0, e.translationX))
         })
         .onEnd((e) => {
            const shouldClose = e.translationX > screenWidth * SWIPE_DISTANCE || e.velocityX > SWIPE_VELOCITY
            if (shouldClose) {
               scheduleOnRN(markClosing)
               swipeX.set(
                  withTiming(
                     screenWidth,
                     { duration: SWIPE_DURATION, easing: Easing.out(Easing.cubic) },
                     (finished) => {
                        if (finished) scheduleOnRN(leave)
                     },
                  ),
               )
            } else {
               swipeX.set(
                  withTiming(0, {
                     duration: SWIPE_DURATION,
                     easing: Easing.out(Easing.cubic),
                  }),
               )
            }
         })
   }, [active, swipeX, markClosing, leave])

// chipsTop: top of the detail chips row (the chips overlay goes from the card chips to there)
// See header
const useZoomTransition = (
   params: ZoomParams | undefined,
   headerHeight: number,
   chipsTop: number,
   options: ZoomOptions = {},
) => {
   // Used for goBack()
   const navigation = useNavigation()
   // Route params, all optional
   const { id, zoomX, zoomY, zoomW, zoomH, chipsX, chipsY, chipsW, chipsH } = params ?? {}
   // Card image rect (null without valid params)
   const source = useMemo(() => toRect({ zoomX, zoomY, zoomW, zoomH }), [zoomX, zoomY, zoomW, zoomH])
   // Card chips rect (null when the card has no chips or no params)
   const chipsSource = useMemo(
      () => toRect({ chipsX, chipsY, chipsW, chipsH }, "chips"),
      [chipsX, chipsY, chipsW, chipsH],
   )
   // Key of the card to hide behind the overlay
   const sourceKey = id != null ? String(id) : null
   // Target of the reverse zoom: the card the screen was opened from, until prepareClose gives another one
   const closeTarget = useRef({ key: sourceKey, image: source, chips: chipsSource })
   // Latest prepareClose, read by goBack
   const prepareCloseRef = useRef(options.prepareClose)
   useEffect(() => {
      prepareCloseRef.current = options.prepareClose
   })
   // active: the screen is presented as a transparent modal (feature flag)
   // enabled: a source rect is available, the zoom animation can run
   const active = ENABLE_ZOOM_TRANSITION
   const enabled = active && source !== null
   // The card chips move with the image (same duration and easing), when the card has some
   const chipsEnabled = enabled && chipsSource !== null

   // Root view of the detail screen (origin of the overlay coordinates)
   const rootRef = useRef<HostInstance>(null)
   // Header image view (measured on the way back: it may be scrolled)
   const headerRef = useRef<HostInstance>(null)
   // Detail chips row view (measured on the way back)
   const chipsRef = useRef<HostInstance>(null)
   // Opening animation already launched (onLayout can fire more than once)
   const isStarted = useRef(false)
   // Opening finished: the header is painted
   const isOpened = useRef(false)
   // The heavy detail content is rendered once the image is in place, not during the zoom animation
   const [isContentReady, setIsContentReady] = useState(!active)
   // The real header is shown (it stays hidden while the overlay flies): its own animations (chevrons) start then
   const [isHeaderShown, setIsHeaderShown] = useState(!enabled)
   // A close is running: ignore further goBack / layout
   const isClosing = useRef(false)

   // Overlay rect in root coordinates
   // Overlay position / size in root coordinates, starting on the card
   const x = useSharedValue(source?.x ?? 0)
   const y = useSharedValue(source?.y ?? 0)
   const width = useSharedValue(source?.width ?? 0)
   const height = useSharedValue(source?.height ?? 0)
   // 0 = card, 1 = header: drives the title strip size in the overlay
   // Also animated 0 <-> 1 on open / close
   const progress = useSharedValue(enabled ? 0 : 1)
   // Opening: image and title end at different times, the handoff waits for both (count of finished parts)
   const finishedParts = useSharedValue(0)
   // Flying overlay (image + title) opacity: visible until the real header takes over
   const overlayOpacity = useSharedValue(enabled ? 1 : 0)
   // Real header image opacity (0 while the overlay flies)
   const headerOpacity = useSharedValue(enabled ? 0 : 1)
   // Detail content (text, chips...) opacity / slide, 0 -> 1
   const content = useSharedValue(active ? 0 : 1)
   // Detail screen own background opacity, 0 -> 1 (list visible behind while 0)
   const background = useSharedValue(active ? 0 : 1)
   // Horizontal offset of the screen during the iOS swipe
   const swipeX = useSharedValue(0)
   // Chips overlay position and width in root coordinates (chips centered in that width)
   const chipsOffsetX = useSharedValue(chipsSource?.x ?? 0)
   const chipsOffsetY = useSharedValue(chipsSource?.y ?? 0)
   const chipsWidth = useSharedValue(chipsSource?.width ?? 0)

   // Hides the card image of the source (WorkCard reads zoomSourceKey)
   const hideSource = useCallback(() => {
      // The opening card, or the card of the work shown when closing (see goBack)
      const key = closeTarget.current.key
      if (key) zoomSourceKey.set(key)
   }, [])

   // Shows it again (only if it is still this card)
   const showSource = useCallback(() => {
      const key = closeTarget.current.key
      if (key && zoomSourceKey.get() === key) zoomSourceKey.set(null)
   }, [])

   // Never leave a card hidden behind
   // Cleanup on unmount
   useEffect(() => showSource, [showSource])

   // Android: hides the Works list while the opened detail covers it, shows it again (see header)
   const hideList = useCallback(() => {
      if (HIDE_LIST) zoomListHidden.set(true)
   }, [])
   const revealList = useCallback(() => {
      if (HIDE_LIST) zoomListHidden.set(false)
   }, [])
   // Never leave the list hidden
   useEffect(() => revealList, [revealList])

   // Root view rect in the window (x, y, width); zeros when not measurable
   const measureRoot = useCallback(() => {
      return new Promise<{ x: number; y: number; width: number }>((resolve) => {
         if (!rootRef.current?.measureInWindow) return resolve({ x: 0, y: 0, width: 0 })
         rootRef.current.measureInWindow((rx, ry, rw) => resolve({ x: rx, y: ry, width: rw }))
      })
   }, [])

   // Allows the heavy detail content to render
   const markContentReady = useCallback(() => setIsContentReady(true), [])

   // Called from the UI thread at the end of the opening
   const markOpened = useCallback(() => {
      isOpened.current = true
      setIsHeaderShown(true)
      // The detail background is opaque now: the card can be shown again behind it, the list hidden (Android)
      showSource()
      hideList()
   }, [showSource, hideList])

   // Flags a close in progress (a ref: no re-render)
   const markClosing = useCallback(() => {
      isClosing.current = true
   }, [])

   // Pop the screen (presented without native animation: everything is animated in JS)
   // Pops the screen
   const leave = useCallback(() => navigation.goBack(), [navigation])

   // Reverse handoff: show the card under the overlay (same image and title strip), then pop right away
   // so the list gets the touches back as soon as the animation looks finished
   // End of the reverse zoom
   const land = useCallback(async () => {
      showSource()
      await nextFrame()
      leave()
   }, [showSource, leave])

   // Forward: source rect -> header rect (or a simple fade without source rect)
   // Starts the forward animation once the root is laid out (one time only)
   const onRootLayout = useCallback(async () => {
      if (!active || isStarted.current || isClosing.current) return
      isStarted.current = true

      // No source rect: plain fade of the background and content
      if (!enabled) {
         background.set(withTiming(1, { duration: FADE_DURATION }))
         content.set(
            withTiming(1, { duration: FADE_DURATION }, (finished) => {
               if (!finished) return
               scheduleOnRN(markContentReady)
               scheduleOnRN(markOpened)
            }),
         )
         return
      }

      hideSource()
      const root = await measureRoot()
      const targetWidth = root.width || Dimensions.get("window").width

      x.set(source.x - root.x)
      y.set(source.y - root.y)
      if (chipsEnabled) {
         chipsOffsetX.set(chipsSource.x - root.x)
         chipsOffsetY.set(chipsSource.y - root.y)
         chipsWidth.set(chipsSource.width)
         chipsOffsetX.set(withTiming(0, { duration: DURATION, easing: EASING }))
         chipsOffsetY.set(withTiming(chipsTop, { duration: DURATION, easing: EASING }))
         chipsWidth.set(withTiming(targetWidth, { duration: DURATION, easing: EASING }))
      }
      // Once the image and the title are both in place: reveal the real header,
      // then remove the overlay once the header is painted
      // Worklet called when the image or the title animation ends; the second call hands off to the real header
      const onOpenPartDone = (finished?: boolean) => {
         "worklet"
         if (!finished) return
         finishedParts.set(finishedParts.get() + 1)
         if (finishedParts.get() < 2) return
         headerOpacity.set(1)
         overlayOpacity.set(withDelay(80, withTiming(0, { duration: 0 })))
         scheduleOnRN(markOpened)
      }

      finishedParts.set(0)
      x.set(withTiming(0, { duration: DURATION, easing: EASING }))
      y.set(withTiming(0, { duration: DURATION, easing: EASING }))
      progress.set(withSpring(1, TITLE_SPRING, onOpenPartDone))
      width.set(
         withTiming(targetWidth, {
            duration: DURATION,
            easing: EASING,
         }),
      )
      height.set(
         withTiming(headerHeight, { duration: DURATION, easing: EASING }, (finished) => {
            "worklet"
            // The image is in place: the content can be rendered (the title may still be bouncing)
            if (finished) scheduleOnRN(markContentReady)
            onOpenPartDone(finished)
         }),
      )
      // The list stays visible behind the growing image, then the white background covers it
      background.set(
         withTiming(1, {
            duration: DURATION * 0.6,
            easing: EASING,
         }),
      )
      content.set(withDelay(DURATION * 0.3, withTiming(1, { duration: DURATION, easing: EASING })))
   }, [
      active,
      enabled,
      source,
      chipsEnabled,
      chipsSource,
      chipsTop,
      chipsOffsetX,
      chipsOffsetY,
      chipsWidth,
      headerHeight,
      measureRoot,
      markOpened,
      markContentReady,
      hideSource,
      x,
      y,
      width,
      height,
      progress,
      finishedParts,
      overlayOpacity,
      headerOpacity,
      content,
      background,
   ])

   // Reverse: current header rect -> source rect, then go back
   // Used by the back button and the Android hardware back
   // Reverse zoom, then pops; falls back to a fade when the card is not reachable
   const goBack = useCallback(async () => {
      if (!active) return navigation.goBack()
      if (isClosing.current) return
      isClosing.current = true
      // The list is about to be uncovered (and its card measured)
      revealList()

      // The detail page may show another work than the opening card: go back to that work's card instead
      const retarget = await prepareCloseRef.current?.()
      if (retarget === false) {
         isClosing.current = false
         if (isOpened.current) hideList()
         return
      }
      if (retarget) {
         showSource()
         closeTarget.current = {
            key: retarget.id,
            image: toRect(retarget.rects),
            chips: toRect(retarget.rects, "chips"),
         }
      }
      // Rects of the card to land on
      const { image: target, chips: chipsTarget } = closeTarget.current

      // No source rect, or card not reachable anymore: simple fade out
      if (!enabled || !target || !isOnScreen(target)) {
         overlayOpacity.set(withTiming(0, { duration: FADE_DURATION }))
         background.set(withTiming(0, { duration: FADE_DURATION }))
         content.set(
            withTiming(0, { duration: FADE_DURATION }, (finished) => {
               if (finished) scheduleOnRN(leave)
            }),
         )
         return
      }

      const root = await measureRoot()
      // Rect of the card in root coordinates
      const rect = { ...target, x: target.x - root.x, y: target.y - root.y }

      // Start from the header current position (it may be scrolled)
      if (isOpened.current && headerRef.current?.measureInWindow) {
         await new Promise<void>((resolve) => {
            headerRef.current!.measureInWindow((hx, hy, hw, hh) => {
               if (hw && hh) {
                  x.set(hx - root.x)
                  y.set(hy - root.y)
                  width.set(hw)
                  height.set(hh)
               }
               resolve()
            })
         })
      }

      // Chips: from the detail chips current position (it may be scrolled) back to the card chips
      if (chipsEnabled && chipsTarget) {
         if (isOpened.current && chipsRef.current?.measureInWindow) {
            await new Promise<void>((resolve) => {
               chipsRef.current!.measureInWindow((cx, cy, cw, ch) => {
                  if (cw && ch) {
                     chipsOffsetX.set(cx - root.x)
                     chipsOffsetY.set(cy - root.y)
                     chipsWidth.set(cw)
                  }
                  resolve()
               })
            })
         }
         chipsOffsetX.set(withTiming(chipsTarget.x - root.x, { duration: DURATION, easing: EASING }))
         chipsOffsetY.set(withTiming(chipsTarget.y - root.y, { duration: DURATION, easing: EASING }))
         chipsWidth.set(withTiming(chipsTarget.width, { duration: DURATION, easing: EASING }))
      }

      hideSource()
      progress.set(1)
      overlayOpacity.set(1)
      headerOpacity.set(0)
      content.set(withTiming(0, { duration: DURATION * 0.5, easing: EASING }))
      // Reveal the list behind the shrinking image
      background.set(
         withTiming(0, {
            duration: DURATION * 0.6,
            easing: EASING,
         }),
      )
      // No title bounce on the way back: the title follows the image, and the screen is popped
      // as soon as they land (the transparent modal blocks the list touches until it is popped)
      x.set(withTiming(rect.x, { duration: DURATION, easing: EASING }))
      y.set(withTiming(rect.y, { duration: DURATION, easing: EASING }))
      progress.set(withTiming(0, { duration: DURATION, easing: EASING }))
      width.set(
         withTiming(rect.width, {
            duration: DURATION,
            easing: EASING,
         }),
      )
      height.set(
         withTiming(rect.height, { duration: DURATION, easing: EASING }, () => {
            scheduleOnRN(land)
         }),
      )
   }, [
      active,
      enabled,
      navigation,
      chipsEnabled,
      chipsOffsetX,
      chipsOffsetY,
      chipsWidth,
      measureRoot,
      hideSource,
      showSource,
      hideList,
      revealList,
      land,
      leave,
      x,
      y,
      width,
      height,
      progress,
      overlayOpacity,
      headerOpacity,
      content,
      background,
   ])

   // Android hardware back plays the reverse zoom too
   // Only while focused: a fullScreenModal gallery on top must handle its own back press
   // Android hardware back handler
   useFocusEffect(
      useCallback(() => {
         if (!active) return
         const subscription = BackHandler.addEventListener("hardwareBackPress", () => {
            goBack()
            return true
         })
         return () => subscription.remove()
      }, [active, goBack]),
   )

   // iOS edge swipe-back: the screen follows the finger, the list is visible behind it
   // Gesture object to wrap the screen in a GestureDetector
   const swipeGesture = useSwipeGesture(active, swipeX, markClosing, leave)

   // Flying image overlay: absolute box following x / y / width / height
   const overlayStyle = useAnimatedStyle(() => ({
      position: "absolute",
      left: 0,
      top: 0,
      width: width.get(),
      height: height.get(),
      opacity: overlayOpacity.get(),
      transform: [{ translateX: x.get() }, { translateY: y.get() }],
   }))

   // Real header image: appears at the handoff
   const headerStyle = useAnimatedStyle(() => ({
      opacity: headerOpacity.get(),
   }))

   // Chips overlay: shown and handed off together with the image overlay
   const chipsOverlayStyle = useAnimatedStyle(() => ({
      position: "absolute",
      left: 0,
      top: 0,
      width: chipsWidth.get(),
      opacity: overlayOpacity.get(),
      transform: [{ translateX: chipsOffsetX.get() }, { translateY: chipsOffsetY.get() }],
   }))

   // Detail chips: hidden while the overlay chips move, revealed with the real header
   const chipsStyle = useAnimatedStyle(() => ({
      opacity: headerOpacity.get(),
   }))

   // Detail content: fade + slide up (CONTENT_OFFSET px)
   const contentStyle = useAnimatedStyle(() => ({
      opacity: content.get(),
      transform: [{ translateY: (1 - content.get()) * CONTENT_OFFSET }],
   }))

   // Navigation header (back button, logo): fades with the content
   const chromeStyle = useAnimatedStyle(() => ({
      opacity: content.get(),
   }))

   // Own background fade
   const backgroundStyle = useAnimatedStyle(() => ({
      opacity: background.get(),
   }))

   // Screen translation while swiping
   const swipeStyle = useAnimatedStyle(() => ({
      transform: [{ translateX: swipeX.get() }],
   }))

   // Styles are undefined when their part is disabled
   return {
      active,
      isContentReady,
      isHeaderShown,
      enabled,
      goBack,
      revealList,
      rootRef,
      headerRef,
      chipsRef,
      chipsEnabled,
      onRootLayout,
      swipeGesture,
      progress,
      swipeStyle: active ? swipeStyle : undefined,
      backgroundStyle: active ? backgroundStyle : undefined,
      chromeStyle: active ? chromeStyle : undefined,
      overlayStyle: enabled ? overlayStyle : undefined,
      headerStyle: enabled ? headerStyle : undefined,
      chipsOverlayStyle: chipsEnabled ? chipsOverlayStyle : undefined,
      chipsStyle: chipsEnabled ? chipsStyle : undefined,
      contentStyle: active ? contentStyle : undefined,
   }
}

export default useZoomTransition
