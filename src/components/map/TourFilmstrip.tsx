/**
 * TourFilmstrip.tsx
 *
 * Photos of the tour point sheet (components/map/MapModal.tsx): the point shown and its neighbors, as the cells of a
 * filmstrip driven by hooks/useTourFilmstrip.tsx. Each cell goes from "full photo" (p = 0, side by side, one sheet
 * width apart: only the centered one is on screen) to "thumbnail of the strip" (p = 1), placed by its distance to the
 * centered point `f`. At rest the centered cell is the photo of the sheet, so there is no handoff.
 * Only the points around `around` are mounted (they also preload the neighbor photos). Ignores touches.
 *
 * Props: points (images), around (index the mounted window is centered on), geometry (tourFilmGeometry), f, p.
 */

// Reanimated: animated views and styles
import Animated, { useAnimatedStyle } from "react-native-reanimated"
import type { SharedValue } from "react-native-reanimated" // Types of the shared value props
import { Image } from "expo-image" // Artwork photo

import type { TourFilmGeometry } from "@/src/hooks/useTourFilmstrip" // Sizes of the strip
import type { TourPoint } from "@/src/types/map" // Tour point (image, name)

// Local image shown while a photo loads
const placeholder = require("@/assets/images/placeholder.png")

// Mounted points on each side of `around`
const WINDOW = 2
// Shade of the thumbnails that are not centered, at p = 1
const SIDE_SHADE = 0.45

// URL of the photo of a point
export const artworkUri = (image: string) => `https://map.farmprod.be/street-art-map-olln/public/img/art/${image}`

// Linear interpolation (worklet)
const lerp = (from: number, to: number, t: number) => {
   "worklet"
   return from + (to - from) * t
}

// Shared values of the hook
interface FilmValues {
   // Centered point (fractional tour index)
   f: SharedValue<number>
   // 0 = full photo, 1 = filmstrip
   p: SharedValue<number>
}

// One cell: sheet-sized at p = 0, thumbnail at p = 1
const FilmCell = ({
   index,
   point,
   geometry,
   f,
   p,
}: FilmValues & { index: number; point: TourPoint; geometry: TourFilmGeometry }) => {
   // Rect of the cell from its distance to the centered point
   const cellStyle = useAnimatedStyle(() => {
      const { width, height, thumbWidth, thumbHeight, stride, centerGrow, radius, centerY } = geometry
      const shrink = p.get()
      const distance = index - f.get()
      // 1 when centered, 0 one stride away or more
      const centered = Math.max(0, 1 - Math.abs(distance))
      const thumbW = thumbWidth * (1 + centerGrow * centered)
      const thumbH = thumbHeight * (1 + centerGrow * centered)
      const cellWidth = lerp(width, thumbW, shrink)
      const x = lerp(distance * width, width / 2 + distance * stride - thumbW / 2, shrink)
      return {
         width: cellWidth,
         height: lerp(height, thumbH, shrink),
         borderRadius: radius * shrink,
         // Off screen: not drawn
         opacity: x >= width || x + cellWidth <= 0 ? 0 : 1,
         transform: [{ translateX: x }, { translateY: lerp(0, centerY - thumbH / 2, shrink) }],
      }
   })

   // Side thumbnails are darker
   const shadeStyle = useAnimatedStyle(() => ({
      opacity: p.get() * (1 - Math.max(0, 1 - Math.abs(index - f.get()))) * SIDE_SHADE,
   }))

   return (
      <Animated.View
         className="absolute top-0 left-0 overflow-hidden"
         style={cellStyle}
      >
         <Image
            source={{ uri: artworkUri(point.image) }}
            className="w-full h-full"
            placeholder={placeholder}
            placeholderContentFit="cover"
            contentFit="cover"
            transition={300}
            accessibilityLabel={point.name ? `Artwork: ${point.name}` : "Artwork"}
         />
         <Animated.View
            className="absolute inset-0 bg-black"
            style={shadeStyle}
         />
      </Animated.View>
   )
}

// See header
const TourFilmstrip = ({
   points,
   around,
   geometry,
   f,
   p,
}: FilmValues & { points: TourPoint[]; around: number; geometry: TourFilmGeometry }) => {
   // Mounted window of points
   const first = Math.max(0, around - WINDOW)
   const last = Math.min(points.length - 1, around + WINDOW)
   const cells = points.slice(first, last + 1)

   return (
      <Animated.View
         pointerEvents="none"
         className="absolute inset-0"
      >
         {cells.map((point, offset) => (
            <FilmCell
               key={first + offset}
               index={first + offset}
               point={point}
               geometry={geometry}
               f={f}
               p={p}
            />
         ))}
      </Animated.View>
   )
}

export default TourFilmstrip
