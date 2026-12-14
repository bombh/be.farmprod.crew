/**
 * MapModal.tsx
 *
 * Bottom sheet (@gorhom/bottom-sheet) showing the details of a tour point. Opened by app/(drawer)/tours/detail.tsx
 * when a marker is pressed (it mounts the modal with the tour points and the pressed index), and removed from there
 * when `onClose` is called.
 *
 * Content: the artwork photo full size (map.farmprod.be/.../img/art/<image>, drawn by TourFilmstrip.tsx), and over
 * its bottom a translucent black block with the group logo ("fpolln" -> Fresh logo, "kosmo12" / "kosmo15" -> Kosmo
 * logo), the title in the marker font, the place name, the optional comment and the walking distance from the user
 * (haversine distance from utils/geo.ts, only when the user position is known); at the very bottom of the block, a
 * progress bar of the tour (TourProgress.tsx). On Android the sheet goes under the navigation bar (edge to edge): the
 * block keeps its black under it but its content (distance, progress bar) is lifted above it. At the top: the indicator line and a round button that opens the system
 * maps app (Apple Maps `maps://` on iOS, `geo:` on Android) on the place.
 *
 * Previous / next ("Pellicule cascade", hooks/useTourFilmstrip.tsx), in the order of the tour JSON, looping (after
 * the last point comes the first): white chevrons in the black block, always shown (centered on the group logo, or on
 * the name line when the group has none), or a horizontal swipe on the sheet. The photo shrinks into a filmstrip of
 * the neighbor points that slides to the new one and grows back (the sheet has no background: the dimmed map shows
 * around the thumbnails); the lines of the block leave upward, the block goes down out of the sheet and comes back up
 * with the new point, its lines coming in from below one after the other with a small bounce.
 * `onIndexChange` tells the screen the new point as soon as the transition starts (the map follows).
 * The sheet opens at one snap point (75% of the screen), can be dragged down to close (onClose; its pan fails on a
 * horizontal move so the swipe is ours), and has a backdrop that blocks touches behind it.
 *
 * Android: the system back closes the sheet (animated, like the pan down) instead of leaving the tour.
 * Props: points (tour points), index (point shown at opening), onIndexChange, onClose, userLocation (optional).
 */

// Layout; Platform.select for the maps URL scheme; Linking opens the maps app; layout event type; screen size
import { View, Text, Pressable, Platform, Linking, useWindowDimensions, BackHandler } from "react-native"
import type { LayoutChangeEvent } from "react-native"
import { useCallback, useEffect, useRef, useState } from "react" // Renderers, handlers, state, sheet ref
import { useSafeAreaInsets } from "react-native-safe-area-context" // Android navigation bar height
import type { ReactNode } from "react" // Children of a line
import BottomSheet, { BottomSheetBackdrop } from "@gorhom/bottom-sheet" // Sheet and its dimmed backdrop
import type { BottomSheetBackdropProps } from "@gorhom/bottom-sheet" // Props given to the backdrop renderer
import { GestureDetector } from "react-native-gesture-handler" // Previous / next swipe
import Animated, { clamp, Easing, useAnimatedStyle } from "react-native-reanimated" // Block and lines
import type { SharedValue } from "react-native-reanimated" // Timelines of the lines
import { Image } from "expo-image" // Group logo
import FontAwesome6 from "@react-native-vector-icons/fontawesome6" // Walking icons
import MaterialIcons from "@react-native-vector-icons/material-icons" // Chevrons (same as the Works)
import { getDistance, formatDistance } from "@/src/utils/geo" // Distance between user and place, formatted
import type { Coordinates } from "@/src/utils/geo" // User position shape
import type { TourPoint } from "@/src/types/map" // Tour point
import useTourFilmstrip, {
   LINE_IN_DELAY,
   LINE_IN_MS,
   LINE_IN_OFFSET,
   LINE_IN_STAGGER,
   LINE_OUT_MS,
   LINE_OUT_OFFSET,
   LINE_OUT_STAGGER,
   wrapIndex,
} from "@/src/hooks/useTourFilmstrip" // Previous / next transition, point at a virtual index
import { PAN_ACTIVATION } from "@/src/lib/filmstrip" // Swipe threshold (the sheet pan gives way to it)
import TourFilmstrip from "./TourFilmstrip" // Photos (filmstrip)
import TourProgress from "./TourProgress" // Progress bar

// Logo of the "fpolln" group
const logo_fresh = require("@/assets/images/logo_fresh.png")
// Logo of the "kosmo12" and "kosmo15" groups
const logo_kosmo = require("@/assets/images/logo_kosmo.png")

// Snap point of the sheet (fraction of the screen height; tours/detail.tsx centers the map above it)
export const SHEET_RATIO = 0.75
const SNAP_POINTS = [`${SHEET_RATIO * 100}%`]
// Sheet: no background (see the render), its pan fails on a horizontal move (the swipe is ours)
const SHEET_BACKGROUND = { backgroundColor: "transparent" }
const SHEET_PAN_OFFSETS = [-PAN_ACTIVATION, PAN_ACTIVATION]
// Chevron touch area and icon size (px), as the Works previous / next
const CHEVRON_SIZE = 44
const CHEVRON_ICON = 32
// Space below the block content (px), room for the progress bar; plus the Android navigation bar
const BLOCK_PADDING_BOTTOM = 48

// Logo of a point group, null when the group has none
const groupLogo = (group: string) => {
   switch (group) {
      case "fpolln":
         return logo_fresh
      case "kosmo12":
      case "kosmo15":
         return logo_kosmo
      default:
         return null
   }
}

// Easing of the lines: leaving (accelerate), arriving (small bounce past the place)
const lineOutEasing = Easing.in(Easing.quad)
const lineInEasing = Easing.bezierFn(0.3, 1.5, 0.5, 1)

// One line of the block: leaves upward on outT, comes in from below on inT, `rank` = its order in the block
const CascadeLine = ({
   rank,
   outT,
   inT,
   className,
   onLayout,
   children,
}: {
   rank: number
   outT: SharedValue<number>
   inT: SharedValue<number>
   className?: string
   onLayout?: (event: LayoutChangeEvent) => void
   children: ReactNode
}) => {
   const style = useAnimatedStyle(() => {
      const out = lineOutEasing(clamp((outT.get() - rank * LINE_OUT_STAGGER) / LINE_OUT_MS, 0, 1))
      const arrival = clamp((inT.get() - LINE_IN_DELAY - rank * LINE_IN_STAGGER) / LINE_IN_MS, 0, 1)
      const bounce = lineInEasing(arrival)
      return {
         opacity: (1 - out) * Math.min(1, bounce),
         transform: [{ translateY: -LINE_OUT_OFFSET * out + LINE_IN_OFFSET * (1 - bounce) }],
      }
   })
   return (
      <Animated.View
         className={className}
         style={style}
         onLayout={onLayout}
      >
         {children}
      </Animated.View>
   )
}

// Builds the maps app URL (search query with the label at the coordinates) and opens it
const openMaps = (point: TourPoint) => {
   const latLng = `${point.geo.lat},${point.geo.lng}`
   const label = encodeURIComponent(point.place)
   const url = Platform.select({
      // Apple Plans
      ios: `maps://0,0?q=${label}@${latLng}`,
      // Default maps app (Google Maps...)
      android: `geo:0,0?q=${latLng}(${label})`,
      // Web: Google Maps in a new tab
      default: `https://www.google.com/maps/search/?api=1&query=${latLng}`,
   })
   Linking.openURL(url)
}

// See header
const MapModal = ({
   points,
   index,
   onIndexChange,
   onClose,
   userLocation = null,
}: {
   // All the points of the tour (previous / next order)
   points: TourPoint[]
   // Point shown when the sheet opens
   index: number
   // Called with the new point when a previous / next transition starts
   onIndexChange?: (index: number) => void
   // Called when the sheet is dismissed
   onClose: () => void
   // User position; without it the distance is not shown
   userLocation?: Coordinates | null
}) => {
   // Sheet, closed by the Android system back
   const sheetRef = useRef<BottomSheet>(null)
   // Android system back: closes the sheet first (onClose follows), the next back leaves the tour
   useEffect(() => {
      const subscription = BackHandler.addEventListener("hardwareBackPress", () => {
         sheetRef.current?.close()
         return true
      })
      return () => subscription.remove()
   }, [])

   // Screen size: first estimate of the sheet content size (replaced by its layout)
   const window = useWindowDimensions()
   const [size, setSize] = useState({ width: window.width, height: window.height * SHEET_RATIO })

   // Android: height of the navigation bar the sheet goes under (iOS: the block already clears the home indicator)
   const insets = useSafeAreaInsets()
   const bottomInset = Platform.OS === "android" ? insets.bottom : 0

   // Vertical centers of the logo and name lines in the block (px): the chevrons are centered on the logo, or on the
   // name when the group has no logo
   const [centers, setCenters] = useState({ logo: 0, name: 0 })

   // Previous / next transition: virtual index it goes to (progress bar, chevrons, photos window), point shown in the
   // block
   const film = useTourFilmstrip({
      index,
      count: points.length,
      width: size.width,
      height: size.height,
      onIndexChange,
   })
   // `active` is a virtual index (the tour loops): its point is `activePoint`
   const { active, shown } = film
   const activePoint = wrapIndex(active, points.length)

   // Point in the block
   const place = points[shown]
   const logo = groupLogo(place.group)
   // Distance as the crow flies from the user to the place: formatted ("350 m", "1.2 km") or null
   const distance =
      userLocation && place.geo
         ? formatDistance(getDistance(userLocation, { latitude: place.geo.lat, longitude: place.geo.lng }))
         : null
   // Order of the lines in the block (the logo is not always there)
   const nameRank = logo ? 1 : 0

   // Black block: moved down / up by the transition, its height is used to leave the sheet
   // (only the shared values are read in the worklet: the `film` object holds the gesture, which cannot be copied)
   const { blockY, blockHeight } = film
   const blockStyle = useAnimatedStyle(() => ({ transform: [{ translateY: blockY.get() }] }))
   const handleBlockLayout = useCallback(
      (event: LayoutChangeEvent) => blockHeight.set(event.nativeEvent.layout.height),
      [blockHeight],
   )
   // Centers of the logo and name lines (chevrons)
   const handleLogoLayout = useCallback((event: LayoutChangeEvent) => {
      const { y, height } = event.nativeEvent.layout
      setCenters((old) => ({ ...old, logo: y + height / 2 }))
   }, [])
   const handleNameLayout = useCallback((event: LayoutChangeEvent) => {
      const { y, height } = event.nativeEvent.layout
      setCenters((old) => ({ ...old, name: y + height / 2 }))
   }, [])
   // Sheet content size (geometry of the filmstrip)
   const handleContentLayout = useCallback((event: LayoutChangeEvent) => {
      const { width, height } = event.nativeEvent.layout
      setSize((old) => (old.width === width && old.height === height ? old : { width, height }))
   }, [])

   // Render backdrop for Bottom Sheet
   // Dimmed backdrop visible from index 0, which swallows touches
   const renderBackdrop = useCallback(
      (props: BottomSheetBackdropProps) => (
         <BottomSheetBackdrop
            appearsOnIndex={0}
            disappearsOnIndex={-1}
            enableTouchThrough={false}
            {...props}
         />
      ),
      [],
   )

   // Previous / next chevrons (always shown: the tour loops), centered on the logo (or the name)
   const chevronTop = (logo ? centers.logo : centers.name) - CHEVRON_SIZE / 2
   const chevrons = [
      { side: "left-0", icon: "chevron-left", label: "Previous artwork", to: active - 1 },
      { side: "right-0", icon: "chevron-right", label: "Next artwork", to: active + 1 },
   ] as const

   // Sheet with dynamic sizing off and pan-down-to-close; no handle component (a custom indicator line is drawn).
   // Its pan fails on a horizontal move: the previous / next swipe takes it. No background: at rest the photo covers
   // the whole sheet, and during previous / next the dimmed map shows around the thumbnails
   return (
      <BottomSheet
         ref={sheetRef}
         snapPoints={SNAP_POINTS}
         index={0}
         enableDynamicSizing={false}
         enablePanDownToClose={true}
         onClose={onClose}
         backdropComponent={renderBackdrop}
         backgroundStyle={SHEET_BACKGROUND}
         handleComponent={null}
         activeOffsetY={SHEET_PAN_OFFSETS}
         failOffsetX={SHEET_PAN_OFFSETS}
      >
         <GestureDetector gesture={film.gesture}>
            <View
               className="flex-1 relative rounded-t-xl overflow-hidden"
               onLayout={handleContentLayout}
            >
               {/* Photos */}
               <TourFilmstrip
                  points={points}
                  around={active}
                  geometry={film.geometry}
                  f={film.f}
                  p={film.p}
               />

               {/* Text */}
               <Animated.View
                  className="bg-black/60 absolute m-0 px-11 pt-5 w-full rounded-xl rounded-b-none bottom-0"
                  style={[{ paddingBottom: BLOCK_PADDING_BOTTOM + bottomInset }, blockStyle]}
                  onLayout={handleBlockLayout}
               >
                  {logo && (
                     <CascadeLine
                        rank={0}
                        outT={film.outT}
                        inT={film.inT}
                        className="mb-4"
                        onLayout={handleLogoLayout}
                     >
                        <Image
                           source={logo}
                           className="w-28 h-28 mx-auto"
                           accessible={false}
                        />
                     </CascadeLine>
                  )}
                  <CascadeLine
                     rank={nameRank}
                     outT={film.outT}
                     inT={film.inT}
                     onLayout={handleNameLayout}
                  >
                     <Text
                        maxFontSizeMultiplier={1.4}
                        className="text-white font-marker text-center text-xl"
                        accessibilityRole="header"
                     >
                        {place.name}
                     </Text>
                  </CascadeLine>

                  <CascadeLine
                     rank={nameRank + 1}
                     outT={film.outT}
                     inT={film.inT}
                  >
                     <Text
                        maxFontSizeMultiplier={2}
                        className="text-white text-center mt-2 text-md"
                     >
                        {place.place}
                     </Text>
                  </CascadeLine>

                  {place.comment && (
                     <CascadeLine
                        rank={nameRank + 2}
                        outT={film.outT}
                        inT={film.inT}
                     >
                        <Text
                           maxFontSizeMultiplier={2}
                           className="text-white text-center mt-2 text-xs"
                        >
                           {place.comment}
                        </Text>
                     </CascadeLine>
                  )}

                  {distance && (
                     <CascadeLine
                        rank={nameRank + (place.comment ? 3 : 2)}
                        outT={film.outT}
                        inT={film.inT}
                     >
                        <View className="flex-row items-center justify-center gap-2 mt-3">
                           <FontAwesome6
                              name="person-walking"
                              iconStyle="solid"
                              size={14}
                              color="white"
                           />
                           <Text
                              maxFontSizeMultiplier={2}
                              className="text-white text-center text-sm"
                              accessibilityLabel={`${distance} from your location`}
                           >
                              {distance}
                           </Text>
                        </View>
                     </CascadeLine>
                  )}

                  {/* Previous / next (white chevrons beside the logo), position in the tour at the bottom */}
                  {points.length > 1 && (
                     <>
                        {chevrons.map(({ side, icon, label, to }) => (
                           <Pressable
                              key={side}
                              onPress={() => film.goTo(to)}
                              accessibilityRole="button"
                              accessibilityLabel={label}
                              hitSlop={8}
                              className={`absolute ${side} w-11 h-11 items-center justify-center active:opacity-50`}
                              style={{ top: chevronTop }}
                           >
                              <MaterialIcons
                                 name={icon}
                                 size={CHEVRON_ICON}
                                 color="white"
                              />
                           </Pressable>
                        ))}
                        <TourProgress
                           count={points.length}
                           active={activePoint}
                           bottomInset={bottomInset}
                        />
                     </>
                  )}
               </Animated.View>

               {/* Indicator line */}
               <View
                  pointerEvents="none"
                  className="flex absolute top-2 items-center w-full"
               >
                  <View className="bg-white/50 w-12 h-1 rounded-sm"></View>
               </View>

               {/* Open Maps app */}
               <Pressable
                  onPress={() => openMaps(place)}
                  accessibilityRole="button"
                  accessibilityLabel={`Directions to ${place.place || place.name || "this place"}`}
                  className="absolute bg-black/70 active:bg-black top-5 right-5 w-16 h-16 rounded-full flex items-center justify-center"
               >
                  <FontAwesome6
                     name="person-walking-arrow-right"
                     iconStyle="solid"
                     size={28}
                     color="white"
                  />
               </Pressable>
            </View>
         </GestureDetector>
      </BottomSheet>
   )
}

export default MapModal
