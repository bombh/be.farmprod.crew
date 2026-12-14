/**
 * TourProgress.tsx
 *
 * Progress bar at the bottom of the black block of the tour point sheet (components/map/MapModal.tsx): one segment
 * per point of the tour, filled up to the shown point; the segment of the shown point is thicker. Filling / emptying
 * and the thickness are animated when `active` changes (previous / next). White, it moves with the block.
 *
 * Props: count (points), active (shown point), bottomInset (Android navigation bar under the block, px).
 */

import { memo, useEffect } from "react" // Segments re-rendered only when their state changes, animations
import { View } from "react-native" // Row of segments
import Animated, {
   useAnimatedStyle,
   useReducedMotion,
   useSharedValue,
   withSpring,
   withTiming,
} from "react-native-reanimated" // Animated views, styles, reduced motion setting, values, animations
import { EASE_OUT } from "@/src/lib/filmstrip" // Same decelerate curve as the photos

// Fill of a segment (ms)
const FILL_MS = 480
// Thickness of the shown point's segment: spring with a small overshoot
const CURRENT_SCALE = 2
const CURRENT_SPRING = { damping: 12, stiffness: 300 }

// One segment: filled (`on`), thicker (`current`); reduceMotion: changes without animation
const Segment = memo(({ on, current, reduceMotion }: { on: boolean; current: boolean; reduceMotion: boolean }) => {
   // Fill 0 -> 1 and thickness 1 -> CURRENT_SCALE
   const fill = useSharedValue(on ? 1 : 0)
   const thickness = useSharedValue(current ? CURRENT_SCALE : 1)

   useEffect(() => {
      fill.set(reduceMotion ? (on ? 1 : 0) : withTiming(on ? 1 : 0, { duration: FILL_MS, easing: EASE_OUT }))
   }, [on, reduceMotion, fill])
   useEffect(() => {
      const to = current ? CURRENT_SCALE : 1
      thickness.set(reduceMotion ? to : withSpring(to, CURRENT_SPRING))
   }, [current, reduceMotion, thickness])

   const trackStyle = useAnimatedStyle(() => ({ transform: [{ scaleY: thickness.get() }] }))
   const fillStyle = useAnimatedStyle(() => ({ transform: [{ scaleX: fill.get() }] }))

   return (
      <Animated.View
         className="flex-1 h-[3px] rounded-sm overflow-hidden bg-white/30"
         style={trackStyle}
      >
         <Animated.View
            className="absolute inset-0 bg-white"
            style={[{ transformOrigin: "left" }, fillStyle]}
         />
      </Animated.View>
   )
})

Segment.displayName = "Segment"

// Distance from the bottom of the block (px), above the Android navigation bar
const PROGRESS_BOTTOM = 24

// See header
const TourProgress = ({ count, active, bottomInset = 0 }: { count: number; active: number; bottomInset?: number }) => {
   // OS setting "reduce motion"
   const reduceMotion = useReducedMotion()
   return (
      <View
         pointerEvents="none"
         className="absolute left-4 right-4 h-2 flex-row items-center gap-[2px]"
         style={{ bottom: PROGRESS_BOTTOM + bottomInset }}
         accessible
         accessibilityRole="progressbar"
         accessibilityLabel={`Artwork ${active + 1} of ${count}`}
      >
         {Array.from({ length: count }, (_, index) => (
            <Segment
               key={index}
               on={index <= active}
               current={index === active}
               reduceMotion={reduceMotion}
            />
         ))}
      </View>
   )
}

export default TourProgress
