/**
 * TourProgress.tsx
 *
 * Progress bar at the bottom of the black block of the tour point sheet (components/map/MapModal.tsx): one segment
 * per point of the tour, filled up to the shown point; the segment of the shown point is thicker. Filling / emptying
 * and the thickness are animated when `active` changes (previous / next). White, it moves with the block.
 *
 * Props: count (points), active (shown point).
 */

import { useEffect } from "react" // Animates the segment when its state changes
import { View } from "react-native" // Row of segments
import Animated, {
   Easing,
   useAnimatedStyle,
   useReducedMotion,
   useSharedValue,
   withSpring,
   withTiming,
} from "react-native-reanimated" // Animated views, styles, values, animations

// Fill of a segment (ms)
const FILL_MS = 480
const FILL_EASING = Easing.bezier(0.22, 1, 0.36, 1)
// Thickness of the shown point's segment: spring with a small overshoot
const CURRENT_SCALE = 2
const CURRENT_SPRING = { damping: 12, stiffness: 300 }

// One segment: filled (`on`), thicker (`current`)
const Segment = ({ on, current }: { on: boolean; current: boolean }) => {
   // OS setting "reduce motion"
   const reduceMotion = useReducedMotion()
   // Fill 0 -> 1 and thickness 1 -> CURRENT_SCALE
   const fill = useSharedValue(on ? 1 : 0)
   const thickness = useSharedValue(current ? CURRENT_SCALE : 1)

   useEffect(() => {
      fill.set(reduceMotion ? (on ? 1 : 0) : withTiming(on ? 1 : 0, { duration: FILL_MS, easing: FILL_EASING }))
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
}

// See header
const TourProgress = ({ count, active }: { count: number; active: number }) => (
   <View
      pointerEvents="none"
      className="absolute bottom-6 left-4 right-4 h-2 flex-row items-center gap-[2px]"
      accessible
      accessibilityRole="progressbar"
      accessibilityLabel={`Artwork ${active + 1} of ${count}`}
   >
      {Array.from({ length: count }, (_, index) => (
         <Segment
            key={index}
            on={index <= active}
            current={index === active}
         />
      ))}
   </View>
)

export default TourProgress
