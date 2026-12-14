/**
 * TourFilmstrip.tsx
 *
 * Photos of the tour point sheet (components/map/MapModal.tsx): the point shown and its neighbors, as the cells of a
 * filmstrip driven by hooks/useTourFilmstrip.tsx. Each cell goes from "full photo" (p = 0, side by side, one sheet
 * width apart: only the centered one is on screen) to "thumbnail of the strip" (p = 1), placed by its distance to the
 * centered point `f`. At rest the centered cell is the photo of the sheet, so there is no handoff.
 * Only the cells around `around` are mounted (they also preload the neighbor photos). The tour loops: a cell is a
 * virtual strip index, showing the point at that index wrapped into the tour (a short tour can show a point twice).
 * Ignores touches.
 *
 * Cell rect and shade: lib/filmstrip.ts (same as the Works filmstrip).
 *
 * Props: points (images), around (virtual index the mounted window is centered on), geometry (useTourFilmstrip), f, p.
 */

import { memo, useMemo } from "react" // Cells re-rendered only when their point changes, stable image source
// Reanimated: animated views and styles
import Animated, { useAnimatedStyle } from "react-native-reanimated"
import type { SharedValue } from "react-native-reanimated" // Types of the shared value props
import { Image } from "expo-image" // Artwork photo

import { wrapIndex } from "@/src/hooks/useTourFilmstrip" // Point at a virtual index
import type { TourFilmGeometry } from "@/src/hooks/useTourFilmstrip" // Sizes of the strip
import { cellStyle, sideShade } from "@/src/lib/filmstrip" // Rect and shade of a cell
import type { TourPoint } from "@/src/types/map" // Tour point (image, name)

// Local image shown while a photo loads
const placeholder = require("@/assets/images/placeholder.png")

// Mounted cells on each side of `around`
const WINDOW = 2

// URL of the photo of a point
const artworkUri = (image: string) => `https://map.farmprod.be/street-art-map-olln/public/img/art/${image}`

// Shared values of the hook
interface FilmValues {
   // Centered point (fractional virtual index, see header)
   f: SharedValue<number>
   // 0 = full photo, 1 = filmstrip
   p: SharedValue<number>
}

// One cell: sheet-sized at p = 0, thumbnail at p = 1
const FilmCell = memo(
   ({ index, point, geometry, f, p }: FilmValues & { index: number; point: TourPoint; geometry: TourFilmGeometry }) => {
      // Rect of the cell from its distance to the centered point
      const rectStyle = useAnimatedStyle(() =>
         cellStyle(geometry, index, f.get(), p.get(), geometry.height, geometry.centerY),
      )
      // Side thumbnails are darker
      const shadeStyle = useAnimatedStyle(() => ({ opacity: sideShade(index, f.get(), p.get()) }))
      // Photo
      const source = useMemo(() => ({ uri: artworkUri(point.image) }), [point.image])

      return (
         <Animated.View
            className="absolute top-0 left-0 overflow-hidden"
            style={rectStyle}
         >
            {/* The cell size is animated: on Android expo-image reloads the photo at each new view size (blank, then a
             fade), unless it keeps the full image (allowDownscaling false); kept in memory, read again at once */}
            <Image
               source={source}
               className="w-full h-full"
               allowDownscaling={false}
               cachePolicy="memory-disk"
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
   },
)

FilmCell.displayName = "FilmCell"

// See header
const TourFilmstrip = ({
   points,
   around,
   geometry,
   f,
   p,
}: FilmValues & { points: TourPoint[]; around: number; geometry: TourFilmGeometry }) => {
   // Mounted window of virtual indexes (a single point has no neighbors)
   const reach = points.length > 1 ? WINDOW : 0
   const cells = Array.from({ length: reach * 2 + 1 }, (_, offset) => around - reach + offset)

   return (
      <Animated.View
         pointerEvents="none"
         className="absolute inset-0"
      >
         {cells.map((index) => (
            <FilmCell
               key={index}
               index={index}
               point={points[wrapIndex(index, points.length)]}
               geometry={geometry}
               f={f}
               p={p}
            />
         ))}
      </Animated.View>
   )
}

export default TourFilmstrip
