/**
 * WorkFilmstrip.tsx
 *
 * Filmstrip drawn over the Work detail header during the previous / next transition (hooks/useWorkFilmstrip.tsx):
 * a translucent black band with sprocket holes, and one cell per work around the shown one. Each cell is a ZoomImage
 * (the same image + title strip as the zoom transition) whose rect goes from "full header" (p = 0, side by side, one
 * screen width apart) to "thumbnail of the strip" (p = 1), placed by its distance to the centered work `f`.
 * At p = 0 the centered cell is exactly the header, which makes the handoff with the real header invisible.
 * Ignores touches (the gesture is on the real header).
 *
 * Props: works (the cells: list index + displayed data), geometry (filmGeometry), f, p, filmY, filmShown (shared
 * values of the hook).
 */

import { View } from "react-native" // Layout of the band and the holes
// Reanimated: animated views, derived value (title strip progress), animated styles
import Animated, { useAnimatedStyle, useDerivedValue } from "react-native-reanimated"
import type { SharedValue } from "react-native-reanimated" // Types of the shared value props

import ZoomImage from "@/src/components/app/ZoomImage" // Image + title strip of a cell
import type { FilmGeometry } from "@/src/hooks/useWorkFilmstrip" // Sizes of the strip
import type { WorkView } from "@/src/utils/works" // Displayed data of a work

// Sprocket holes: width, gap (px)
const HOLE_WIDTH = 9
const HOLE_GAP = 9
// Holes pattern period (px)
const HOLE_PERIOD = HOLE_WIDTH + HOLE_GAP
// Shade of the thumbnails that are not centered, at p = 1
const SIDE_SHADE = 0.45
// Band height at p = 0, as a fraction of its full height (it opens while the header shrinks)
const BAND_START_SCALE = 0.45

// Shared values of the hook
interface FilmValues {
   // Centered work (fractional list index)
   f: SharedValue<number>
   // 0 = header, 1 = filmstrip
   p: SharedValue<number>
}

// One work of the strip
interface FilmWork {
   // Index in the Works list
   index: number
   // Displayed data
   work: WorkView
}

// Linear interpolation (worklet)
const lerp = (from: number, to: number, t: number) => {
   "worklet"
   return from + (to - from) * t
}

// One cell: header-sized at p = 0, thumbnail at p = 1
const FilmCell = ({ index, work, geometry, f, p }: FilmWork & FilmValues & { geometry: FilmGeometry }) => {
   // Title strip: header size at p = 0, card size at p = 1
   const titleProgress = useDerivedValue(() => 1 - p.get())

   // Rect of the cell from its distance to the centered work
   const cellStyle = useAnimatedStyle(() => {
      const { width, headerHeight, thumbWidth, stride, centerGrow, radius } = geometry
      const shrink = p.get()
      const distance = index - f.get()
      // 1 when centered, 0 one stride away or more
      const centered = Math.max(0, 1 - Math.abs(distance))
      const thumbW = thumbWidth * (1 + centerGrow * centered)
      const thumbH = thumbW * (geometry.thumbHeight / thumbWidth)
      const cellWidth = lerp(width, thumbW, shrink)
      const x = lerp(distance * width, width / 2 + distance * stride - thumbW / 2, shrink)
      return {
         position: "absolute",
         left: 0,
         top: 0,
         width: cellWidth,
         height: lerp(headerHeight, thumbH, shrink),
         borderRadius: radius * shrink,
         // Off screen: not drawn
         opacity: x >= width || x + cellWidth <= 0 ? 0 : 1,
         transform: [{ translateX: x }, { translateY: lerp(0, headerHeight / 2 - thumbH / 2, shrink) }],
      }
   })

   // Side thumbnails are darker
   const shadeStyle = useAnimatedStyle(() => ({
      opacity: p.get() * (1 - Math.max(0, 1 - Math.abs(index - f.get()))) * SIDE_SHADE,
   }))

   return (
      <ZoomImage
         style={cellStyle}
         uri={work.imgHeader}
         thumbUri={work.imgThumb}
         title={work.title}
         progress={titleProgress}
      >
         <Animated.View
            pointerEvents="none"
            className="absolute inset-0 bg-black"
            style={shadeStyle}
         />
      </ZoomImage>
   )
}

// A row of sprocket holes, scrolling with the strip
const Holes = ({ geometry, f, p, edge }: FilmValues & { geometry: FilmGeometry; edge: "top" | "bottom" }) => {
   // Enough holes to cover the width plus one period on each side
   const count = Math.ceil(geometry.width / HOLE_PERIOD) + 2

   // Moves with the strip (modulo one period, the pattern repeats)
   const style = useAnimatedStyle(() => {
      const travel = f.get() * lerp(geometry.width, geometry.stride, p.get())
      return { transform: [{ translateX: -(((travel % HOLE_PERIOD) + HOLE_PERIOD) % HOLE_PERIOD) }] }
   })

   return (
      <Animated.View
         className={`absolute flex-row ${edge === "top" ? "top-[7px]" : "bottom-[7px]"}`}
         style={[{ left: -HOLE_PERIOD, gap: HOLE_GAP }, style]}
      >
         {Array.from({ length: count }, (_, hole) => (
            <View
               key={hole}
               className="h-[6px] rounded-sm bg-white/55"
               style={{ width: HOLE_WIDTH }}
            />
         ))}
      </Animated.View>
   )
}

// See header
const WorkFilmstrip = ({
   works,
   geometry,
   f,
   p,
   filmY,
   filmShown,
}: FilmValues & {
   works: FilmWork[]
   geometry: FilmGeometry
   filmY: SharedValue<number>
   filmShown: SharedValue<number>
}) => {
   // Whole strip: visible during a transition, starts where the header is
   const layerStyle = useAnimatedStyle(() => ({
      opacity: filmShown.get(),
      transform: [{ translateY: filmY.get() }],
   }))

   // Band: opens and darkens while the header shrinks
   const bandStyle = useAnimatedStyle(() => ({
      opacity: Math.min(1, p.get() * 1.7),
      transform: [{ scaleY: lerp(BAND_START_SCALE, 1, p.get()) }],
   }))

   return (
      <Animated.View
         pointerEvents="none"
         className="absolute top-0 left-0 right-0"
         style={[{ height: geometry.headerHeight }, layerStyle]}
      >
         <Animated.View
            className="absolute left-0 right-0 overflow-hidden bg-black/70"
            style={[{ top: (geometry.headerHeight - geometry.bandHeight) / 2, height: geometry.bandHeight }, bandStyle]}
         >
            <Holes
               geometry={geometry}
               f={f}
               p={p}
               edge="top"
            />
            <Holes
               geometry={geometry}
               f={f}
               p={p}
               edge="bottom"
            />
         </Animated.View>
         {works.map(({ index, work }) => (
            <FilmCell
               key={work.id}
               index={index}
               work={work}
               geometry={geometry}
               f={f}
               p={p}
            />
         ))}
      </Animated.View>
   )
}

export default WorkFilmstrip
