/**
 * ActiveMarker.tsx
 *
 * Highlight of the tour point shown in the sheet (components/map/MapModal.tsx), drawn by components/map/Map.tsx in
 * place of the native pin of that point (hidden meanwhile: the legacy iOS pin is not drawn exactly on its coordinate,
 * this one is): a bigger pin of the group color (MapMarker.tsx `pinColor`), in front of the others,
 * which pops up from its tip with a bounce once the camera has (nearly) arrived (`delay`), then a ring pulses around
 * its tip.
 * The native pins (legacy iOS pins) cannot be resized nor animated, hence this custom marker drawn with views and
 * animated with Reanimated. Map.tsx mounts a new one (key) for each point, so each change plays the pop again.
 *
 * Platforms: on iOS (Apple Maps) a custom marker is a live view, the animation runs as is and the ring pulses for as
 * long as the sheet is open. On Android (Google Maps) a marker is an image of its view, taken when React renders it:
 * the Reanimated frames (drawn without React) never reach that image, so the pin stayed at scale 0 (invisible). There
 * the pin is shown at once, bigger, with no pop nor ring, and the image is taken once (`tracksViewChanges` briefly).
 * Reduced motion: the pin is shown at once, no ring.
 *
 * Props: point (tour point), delay (ms before the pop: the camera pan of Map.tsx).
 */

import { memo, useEffect, useMemo, useState } from "react" // Re-render only for its point, start, Android redraw
import { Platform, View } from "react-native" // Platform (Android: static pin), pin parts
import { Marker } from "react-native-maps" // Native map marker with a custom view
// Reanimated: animated views, easing, reduced motion setting, styles, values, animations
import Animated, {
   Easing,
   useAnimatedStyle,
   useReducedMotion,
   useSharedValue,
   withDelay,
   withRepeat,
   withSpring,
   withTiming,
} from "react-native-reanimated"
import { pinColor } from "./MapMarker" // Color of the point group
import type { TourPoint } from "@/src/types/map" // The highlighted point

// Marker view (px): the pin tip is at TIP_Y, room is left below it for the ring
const VIEW_WIDTH = 72
const VIEW_HEIGHT = 112
const TIP_Y = 80
// Pin head: a square turned by 45° with three round corners (the sharp one is the tip), its white border, the dot
const HEAD_SIZE = 36
const HEAD_BORDER = 3
const DOT_SIZE = 12
// Center of the head: the corner of the turned square is half a diagonal below it
const HEAD_CENTER_Y = TIP_Y - (HEAD_SIZE * Math.SQRT2) / 2
// Ring around the tip (diameter, border)
const RING_SIZE = 56
const RING_BORDER = 3

// Placement: iOS moves the view center up so the tip is on the point; Android anchors the view at its tip
const CENTER_OFFSET = { x: 0, y: VIEW_HEIGHT / 2 - TIP_Y }
const ANCHOR = { x: 0.5, y: TIP_Y / VIEW_HEIGHT }

// Pop: spring with a visible bounce
const POP_SPRING = { damping: 9, stiffness: 240, mass: 0.9 }
// Ring: one pulse (ms), starts this long after the pop, pulses as long as shown
const RING_MS = 1400
const RING_AFTER_POP = 150
// Android: no animation (see header), the pin is drawn this much bigger; its image is taken during REDRAW_MS
const IS_ANDROID = Platform.OS === "android"
const ANDROID_SCALE = 1.3
const REDRAW_MS = 500

// See header
const ActiveMarker = memo(({ point, delay }: { point: TourPoint; delay: number }) => {
   // OS setting "reduce motion", or Android (static pin)
   const isStatic = useReducedMotion() || IS_ANDROID
   // Pin scale (0 -> 1 with a bounce; static: 1, bigger on Android) and ring progress (0 -> 1 per pulse)
   const scale = useSharedValue(IS_ANDROID ? ANDROID_SCALE : isStatic ? 1 : 0)
   const ring = useSharedValue(0)
   // Android: the marker image is taken while tracking
   const [isTracking, setTracking] = useState(true)
   // Position of the point
   const coordinate = useMemo(() => ({ latitude: point.geo.lat, longitude: point.geo.lng }), [point])

   // Pop then pulses, once per mounted point
   useEffect(() => {
      if (!isStatic) {
         scale.set(withDelay(delay, withSpring(1, POP_SPRING)))
         ring.set(
            withDelay(
               delay + RING_AFTER_POP,
               withRepeat(withTiming(1, { duration: RING_MS, easing: Easing.out(Easing.cubic) }), -1, false),
            ),
         )
      }
      if (!IS_ANDROID) return
      const timer = setTimeout(() => setTracking(false), REDRAW_MS)
      return () => clearTimeout(timer)
   }, [delay, isStatic, scale, ring])

   // Pin grows from its tip
   const pinStyle = useAnimatedStyle(() => ({ transform: [{ scale: scale.get() }] }))
   // Ring grows and fades out
   const ringStyle = useAnimatedStyle(() => {
      const t = ring.get()
      return { opacity: t === 0 ? 0 : 0.8 * (1 - t), transform: [{ scale: 0.3 + 1.3 * t }] }
   })

   const color = pinColor(point.group)

   return (
      <Marker
         coordinate={coordinate}
         centerOffset={CENTER_OFFSET}
         anchor={ANCHOR}
         tracksViewChanges={isTracking}
         tappable={false}
         zIndex={1000}
      >
         <View
            pointerEvents="none"
            style={{ width: VIEW_WIDTH, height: VIEW_HEIGHT }}
         >
            {/* Ring around the tip */}
            <Animated.View
               className="absolute rounded-full"
               style={[
                  {
                     left: (VIEW_WIDTH - RING_SIZE) / 2,
                     top: TIP_Y - RING_SIZE / 2,
                     width: RING_SIZE,
                     height: RING_SIZE,
                     borderWidth: RING_BORDER,
                     borderColor: color,
                  },
                  ringStyle,
               ]}
            />
            {/* Pin, scaled from its tip */}
            <Animated.View
               className="absolute inset-0"
               style={[{ transformOrigin: [VIEW_WIDTH / 2, TIP_Y, 0] }, pinStyle]}
            >
               <View
                  className="absolute border-white"
                  style={{
                     left: (VIEW_WIDTH - HEAD_SIZE) / 2,
                     top: HEAD_CENTER_Y - HEAD_SIZE / 2,
                     width: HEAD_SIZE,
                     height: HEAD_SIZE,
                     backgroundColor: color,
                     borderWidth: HEAD_BORDER,
                     borderTopLeftRadius: HEAD_SIZE / 2,
                     borderTopRightRadius: HEAD_SIZE / 2,
                     borderBottomLeftRadius: HEAD_SIZE / 2,
                     transform: [{ rotate: "45deg" }],
                  }}
               />
               <View
                  className="absolute rounded-full bg-white"
                  style={{
                     left: (VIEW_WIDTH - DOT_SIZE) / 2,
                     top: HEAD_CENTER_Y - DOT_SIZE / 2,
                     width: DOT_SIZE,
                     height: DOT_SIZE,
                  }}
               />
            </Animated.View>
         </View>
      </Marker>
   )
})

ActiveMarker.displayName = "ActiveMarker"

export default ActiveMarker
