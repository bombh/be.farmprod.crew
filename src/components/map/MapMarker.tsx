/**
 * MapMarker.tsx
 *
 * One pin of the tour map (react-native-maps `Marker`), rendered for each point of a tour by components/map/Map.tsx.
 * Pressing it calls `onPress(point)`, which opens the MapModal with that point.
 *
 * The pin color depends on the point's `group` (TourPoint.group): "fpolln" black, "kosmo12" turquoise, "kosmo15"
 * tomato, "statue" indigo, anything else yellow. `tracksViewChanges={false}` avoids re-rendering the native marker
 * view. On iOS `useLegacyPinView` uses classic pins because the default marker views hide the ones that overlap.
 */

import { memo, useMemo } from "react" // Re-rendered only when its point changes (the list skips the shown point)
import { Marker } from "react-native-maps" // Native map marker
import type { TourPoint } from "@/src/types/map" // The tour point displayed

// Pin color of a point group (also used by ActiveMarker.tsx)
export const pinColor = (group: string) => {
   switch (group) {
      case "fpolln":
         return "black"
      case "kosmo12":
         return "turquoise"
      case "kosmo15":
         return "tomato"
      case "statue":
         return "indigo"
      default:
         return "yellow"
   }
}

// point: tour point; onPress: called with it when the pin is pressed
const MapMarker = memo(
   ({
      point,
      onPress,
   }: {
      // Tour point (position and group)
      point: TourPoint
      // Called with the point on press
      onPress: (point: TourPoint) => void
   }) => {
      // Position of the point
      const coordinate = useMemo(() => ({ latitude: point.geo.lat, longitude: point.geo.lng }), [point])
      return (
         <Marker
            onPress={() => onPress(point)}
            coordinate={coordinate}
            tracksViewChanges={false}
            // iOS: classic pins, the default marker views hide the ones that overlap (~10 of 35 shown in the center)
            useLegacyPinView
            // Color by group
            pinColor={pinColor(point.group)}
         />
      )
   },
)

MapMarker.displayName = "MapMarker"

export default MapMarker
