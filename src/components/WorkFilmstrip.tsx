/**
 * WorkFilmstrip.tsx
 *
 * Filmstrip drawn over the Work detail header during the previous / next transition (hooks/useWorkFilmstrip.tsx):
 * the images of the works around the shown one, side by side (no band behind them). Each cell is a ZoomImage
 * (the same image + title strip as the zoom transition) whose rect goes from "full header" (p = 0, side by side, one
 * screen width apart) to "thumbnail of the strip" (p = 1), placed by its distance to the centered work `f`.
 * At p = 0 the centered cell is exactly the header, which makes the handoff with the real header invisible.
 * Ignores touches (the gesture is on the real header). Cell rect and shade: lib/filmstrip.ts (same as the tour sheet).
 *
 * Props: works (the cells: list index + displayed data), geometry (filmGeometry), f, p, filmY, filmShown (shared
 * values of the hook).
 */

// Reanimated: animated views, derived value (title strip progress), animated styles
import Animated, { useAnimatedStyle, useDerivedValue } from "react-native-reanimated"
import type { SharedValue } from "react-native-reanimated" // Types of the shared value props

import ZoomImage from "@/src/components/app/ZoomImage" // Image + title strip of a cell
import type { FilmGeometry } from "@/src/hooks/useWorkFilmstrip" // Sizes of the strip
import { cellStyle, sideShade } from "@/src/lib/filmstrip" // Rect and shade of a cell
import type { WorkView } from "@/src/utils/works" // Displayed data of a work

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

// One cell: header-sized at p = 0, thumbnail at p = 1
const FilmCell = ({ index, work, geometry, f, p }: FilmWork & FilmValues & { geometry: FilmGeometry }) => {
   // Title strip: header size at p = 0, card size at p = 1
   const titleProgress = useDerivedValue(() => 1 - p.get())

   // Rect of the cell from its distance to the centered work
   const rectStyle = useAnimatedStyle(() => {
      const { headerHeight } = geometry
      return {
         position: "absolute",
         left: 0,
         top: 0,
         ...cellStyle(geometry, index, f.get(), p.get(), headerHeight, headerHeight / 2),
      }
   })

   // Side thumbnails are darker
   const shadeStyle = useAnimatedStyle(() => ({ opacity: sideShade(index, f.get(), p.get()) }))

   return (
      <ZoomImage
         style={rectStyle}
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

   return (
      <Animated.View
         pointerEvents="none"
         className="absolute top-0 left-0 right-0"
         style={[{ height: geometry.headerHeight }, layerStyle]}
      >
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
