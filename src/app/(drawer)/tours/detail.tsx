/**
 * detail.tsx (src/app/(drawer)/tours, route "/tours/detail")
 *
 * Tour detail screen: the interactive map of one tour. Pushed by components/TourCard.tsx with the route params `id`
 * (tour JSON name) and `title` (shown on the radar).
 *
 * How it works:
 * 1. `useFetch("app/data/places.<id>.json")` downloads the tour (camera param + points), cached on disk.
 * 2. `useTransitionEnd` waits for the push animation to finish; `isMapShown` = transition over, data loaded, points ok.
 *    The heavy native MapView is only created then, while the TourRadar overlay (pulsing rings + title) covers
 *    the wait.
 * 3. `useTourIntro` plays the fly-over (preloads zoom levels under the overlay, fades the overlay, flies the camera to
 *    the tour, then shows the markers); its values are passed to <Map>.
 * 4. `useUserLocation` asks the location permission: the map shows the user and a "locate me" button, and the modal
 *    shows the distance to the point.
 * 5. Pressing a marker (`handleMarkerPress`) opens the MapModal bottom sheet on that point (its index in the tour);
 *    closing it clears `selected`. The sheet goes to the previous / next point of the tour (`handlePointChange`): the
 *    map camera pans (same zoom) so the point lands in the middle of the map band left visible above the sheet; the
 *    pressed point is centered there too. The shown point (`activeIndex`) is highlighted on the map (ActiveMarker).
 * On a download error a <Loading> with a Try again button replaces the map. The back bar (no logo) is HeaderBack.
 */

import { View, useWindowDimensions } from "react-native" // Containers, screen height (visible map band)
import { useSafeAreaInsets } from "react-native-safe-area-context" // Top inset (header height)
import { useLocalSearchParams } from "expo-router" // Route params (id, title)
import { useCallback, useMemo, useRef, useState } from "react" // Stable handlers, points, map ref, local state

import HeaderBack from "@/src/layouts/HeaderBack" // Back bar
import useFetch from "@/src/hooks/useFetch" // Downloads the tour JSON
import Loading from "@/src/components/app/Loading" // Error / Try again placeholder
import useTransitionEnd from "@/src/hooks/useTransitionEnd" // Waits for the push animation before creating the map
import useUserLocation from "@/src/hooks/useUserLocation" // Foreground location permission and position
import useTourIntro from "@/src/hooks/useTourIntro" // Fly-over intro state machine
import Map from "@/src/components/map/Map" // Interactive map
import type { MapHandle } from "@/src/components/map/Map" // Imperative handle of the map
import MapModal from "@/src/components/map/MapModal" // Bottom sheet with the details of a point
import TourRadar from "@/src/components/map/TourRadar" // Loading overlay
import type { TourPoint } from "@/src/types/map" // Tour point

// Height of the back bar below the safe area (px, HeaderBack h-14)
const HEADER_HEIGHT = 56
// Part of the screen left to the map above the sheet (the sheet takes 75%)
const MAP_BAND = 0.25

// Screen of the route
export default function Screen() {
   // States
   // Index of the point the modal opened on, null when it is closed
   const [selected, setSelected] = useState<number | null>(null)
   // Index of the point shown in the modal (highlighted on the map), null when it is closed
   const [activeIndex, setActiveIndex] = useState<number | null>(null)
   // True once the push animation is over
   const { isTransitionEnd } = useTransitionEnd()
   // Imperative handle of the map (camera flights by the intro, camera follows the sheet)
   const mapRef = useRef<MapHandle>(null)
   // Screen height and top inset: middle of the map band visible above the sheet
   const { height } = useWindowDimensions()
   const insets = useSafeAreaInsets()
   const focusY = (insets.top + HEADER_HEIGHT + height * MAP_BAND) / 2

   // Hooks
   // Route params
   const params = useLocalSearchParams<{ id: string; title?: string }>()
   // Tour name and title from the route
   const { id, title } = params
   // Tour JSON (typed TourPlaces)
   const { data, isLoading, isError, refetch } = useFetch(`app/data/places.${id}.json`)
   // Permission state and user position
   const { hasPermission, location } = useUserLocation()

   // The map is created once the screen transition is over (heavy native view), the radar covers the wait
   // The map can be mounted
   const isMapShown = isTransitionEnd && !isLoading && !isError && Array.isArray(data?.points)
   // "Survol": overview -> camera flight to the tour, the markers appear when it arrives
   // Intro state and handlers (see hooks/useTourIntro.tsx)
   const intro = useTourIntro(isMapShown ? data : null, mapRef, isMapShown)

   // Tour points (empty while loading)
   const points = useMemo<TourPoint[]>(() => (isMapShown ? data.points : []), [isMapShown, data])

   // The point is highlighted and the map camera pans so it lands in the visible band above the sheet
   const handlePointChange = useCallback(
      (index: number) => {
         const point = points[index]
         if (!point) return
         setActiveIndex(index)
         mapRef.current?.focusPoint({ latitude: point.geo.lat, longitude: point.geo.lng }, focusY)
      },
      [points, focusY],
   )

   // Handle map's marker press (stable while the tour is the same: the markers are memoized)
   // Called with the pressed point: opens the modal on it and centers it above the sheet
   const handleMarkerPress = useCallback(
      (point: TourPoint) => {
         const index = points.indexOf(point)
         if (index < 0) return
         setSelected(index)
         handlePointChange(index)
      },
      [points, handlePointChange],
   )

   // HeaderBack, then the map + radar (or the error), then the modal outside the container so it covers the screen
   return (
      <>
         <HeaderBack hideLogo />
         <View className="flex-1 bg-white dark:bg-neutral-950">
            {isError ? (
               <Loading
                  key={`loading${id}`}
                  label="Loading Tour"
                  isError={isError}
                  refetch={refetch}
               />
            ) : (
               <>
                  {isMapShown && (
                     <Map
                        ref={mapRef}
                        data={data}
                        onMarkerPress={handleMarkerPress}
                        hasLocationPermission={hasPermission}
                        userLocation={location}
                        initialRegion={intro.initialRegion}
                        region={intro.region}
                        onMapReady={intro.onMapReady}
                        showMarkers={intro.showMarkers}
                        activeIndex={activeIndex}
                     />
                  )}
                  {intro.isOverlayVisible && (
                     <TourRadar
                        title={title}
                        style={intro.overlayStyle}
                     />
                  )}
               </>
            )}
         </View>
         {selected !== null && points[selected] && (
            <MapModal
               points={points}
               index={selected}
               onIndexChange={handlePointChange}
               userLocation={location}
               onClose={() => {
                  setSelected(null)
                  setActiveIndex(null)
               }}
            />
         )}
      </>
   )
}
