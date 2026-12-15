/**
 * WorkDetail.tsx
 *
 * Work detail screen: header image, title, city / year chips, excerpt and the full Ghost HTML content of a work.
 * Exposed as the route `(drawer)/works/detail` (its file re-exports this component). `picturesPathname` selects the
 * gallery route opened when a content picture is pressed (default "/works/pictures").
 *
 * Route params (set by components/WorkCard.tsx, all strings): id, title, excerpt, imgHeader (large image), imgThumb
 * (the card thumbnail), tagText ("City • Year"), chips (JSON of { type, slug, label }) and the measured card rects
 * used by the zoom transition. Title / excerpt / image come from the params so the screen shows instantly; the HTML
 * content is loaded with `useAPI(...workDetailRequest(id))` (same query as the prefetch done by the card).
 *
 * Features and how they combine:
 * - Zoom transition (hooks/useZoomTransition.tsx): the screen is a transparent modal; a ZoomImage overlay flies from
 *   the card image to the header, the card chips move under the header, the background and content fade in, and the
 *   heavy RenderHtml content mounts once the image is in place (`isContentReady`). An iOS edge swipe (GestureDetector)
 *   goes back, and the BackBar (back + share) is drawn inside the screen. Without the zoom (flag off): a native
 *   HeaderBack is used instead and the content shows directly.
 * - Chip flight (hooks/useChipFlight.tsx): pressing a chip makes it fly to the subtitle of the Works list filtered on
 *   it (overlay at the bottom of the tree), then the screen closes.
 * - Previous / next (hooks/useWorkFilmstrip.tsx, components/WorkFilmstrip.tsx, lib/worksNav.ts): white chevrons at
 *   both ends of the title strip (hidden on the first / last work) or a horizontal swipe on the header show the neighbor works of the
 *   Works list (filter applied) without leaving the screen: the header shrinks into a filmstrip that slides, and the
 *   new thumbnail grows back into the header. The shown work is then local state (`shown`, null = the opening work of
 *   the params). The neighbors are prefetched (content + large image), the next list page is loaded near its end,
 *   and the back button zooms back to the card of the shown work (the list is scrolled to it behind the page).
 * - Share button (utils/share.ts) appears when the post has a url.
 * - Loading / error of the content: <Loading> under the excerpt.
 * HEADER_HEIGHT is set as a style (336 px) because it is also the zoom transition target.
 */

import { Pressable, View, Text } from "react-native" // Layout, text, previous / next chevrons
import type { HostInstance } from "react-native" // Native view ref type
import { Image } from "expo-image" // Header image; prefetch of the neighbor works
import { useLocalSearchParams, useNavigation } from "expo-router" // Route params; goBack
import { GestureDetector } from "react-native-gesture-handler" // iOS swipe-back (screen), previous / next swipe (header)
// Animated wrappers driven by the zoom / flight / filmstrip styles; scroll view ref; show / hide animations
import Animated, { Easing, FadeIn, FadeOut, useAnimatedRef } from "react-native-reanimated"
// Memoized callbacks and lists, shown work, list subscription, prefetch effects
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react"
import MaterialIcons from "@react-native-vector-icons/material-icons" // Previous / next chevrons

import useAPI, { prefetchAPI } from "@/src/hooks/useAPI" // Loads the work content; prefetches the neighbors
import { onlineManager } from "@tanstack/react-query" // Back online: new attempt of a failed header image
import HeaderBack, { BackBar } from "@/src/layouts/HeaderBack" // Native header (no zoom) / in-screen bar (zoom)
import RenderHtml from "@/src/components/app/RenderHtml" // Renders the Ghost content
import Loading from "@/src/components/app/Loading" // Loading / error placeholder
import ZoomImage from "@/src/components/app/ZoomImage" // Flying image overlay of the zoom
// Title over the header image; height and side space of its header size (previous / next chevrons)
import { HEADER_HEIGHT as TITLE_STRIP_HEIGHT, HEADER_STRIP_SIDE, TitleStrip } from "@/src/components/app/TitleStrip"
// Chips row; fallback items from the "City • Year" text
import TagChips, { labelsToItems } from "@/src/components/app/TagChips"
import Chip from "@/src/components/app/Chip" // Chip drawn by the chip flight overlay
import useZoomTransition from "@/src/hooks/useZoomTransition" // Zoom transition state and styles
import useChipFlight from "@/src/hooks/useChipFlight" // Chip flight state and styles
import useWorkFilmstrip from "@/src/hooks/useWorkFilmstrip" // Previous / next transition
import WorkFilmstrip from "@/src/components/WorkFilmstrip" // Filmstrip drawn during previous / next
// Works of the list, next page, card of the shown work (return zoom)
import { getWorks, loadMoreWorks, revealWorkCard, subscribeWorks } from "@/src/lib/worksNav"
import { shareLink } from "@/src/utils/share" // Native share sheet
// Request tuple of the detail (shared with the card prefetch); displayed data of a work; image sizes
import { resizeImage, toWorkView, workDetailRequest } from "@/src/utils/works"
import type { WorkTagChip, WorkView } from "@/src/utils/works" // Chip shape; displayed data of a work
import type { GhostPostsResponse } from "@/src/types/ghost" // Shape of the detail response

// Local image shown while the header loads
const placeholder = require("@/assets/images/placeholder.png")

// Header image height, also the zoom transition target: set as a style (h-96 is 336px with NativeWind rem = 14,
// a mismatch made the image and title jump at the end of the transition)
const HEADER_HEIGHT = 336
// Space between the header image and the city / year chips (also the zoom transition target of the chips)
// Gap in px
const CHIPS_GAP = 14
// Previous / next chevrons, white, in the side space of the title strip (px)
const NAV_CHEVRON_SIZE = 32
// Fade-in of a chevron when it appears (screen opened, or moving off the first / last work)
const CHEVRON_FADE_IN = FadeIn.duration(220).easing(Easing.out(Easing.quad))
// Works kept around the shown one in the filmstrip (each side)
const FILM_NEIGHBORS = 2
// The next list page is loaded when the shown work is this close to the last loaded one
const LOAD_MORE_AHEAD = 3

// Route params set by WorkCard (strings): the card, its image / chips rects (zoom transition) and its chips (JSON)
// id and title are always set by WorkCard, the others may be missing (no image, no chips...)
// Fields below are all strings (route params)
type WorkDetailParams = {
   // Ghost post id
   id: string
   // Work title
   title: string
   // Short text under the header
   excerpt?: string
   // Large header image URL
   imgHeader?: string
   // Thumbnail URL already cached by the list (placeholder)
   imgThumb?: string
   // "City • Year" text (fallback chips)
   tagText?: string
   // JSON of the chip list
   chips?: string
}

// City / year chips passed by the card (JSON): [{ type, slug, label }]
// Parses the chips param; [] when missing or invalid
const parseChips = (value?: string): WorkTagChip[] => {
   try {
      // Items of the chips row: pressable (start the flight) when chip data exists, else plain labels
      const chips = JSON.parse(value ?? "[]")
      return Array.isArray(chips) ? chips : []
   } catch {
      return []
   }
}

/**
 * Work detail screen (works/detail route).
 * picturesPathname: gallery route opened when an image is pressed (in the same stack)
 */
// See header
const WorkDetail = ({
   // Gallery route opened by a pressed picture
   picturesPathname = "/works/pictures",
}: {
   picturesPathname?: "/works/pictures" | "/20years/pictures"
}) => {
   // Get route params
   // All route params
   const params = useLocalSearchParams<WorkDetailParams>()
   // Used to close the screen
   const navigation = useNavigation()

   // Works of the Works list (filter applied), to find the previous / next ones
   const { works, hasMore } = useSyncExternalStore(subscribeWorks, getWorks)
   // Work shown after a previous / next, null = the opening work (params)
   const [shown, setShown] = useState<WorkView | null>(null)
   // The content HTML is unmounted during a previous / next transition (heavy to build while animating)
   const [isNavigating, setIsNavigating] = useState(false)
   // City / year chips of the opening work (JSON param)
   const paramChips = useMemo(() => parseChips(params.chips), [params.chips])
   // Opening work, displayed right away from the params
   const opening: WorkView = useMemo(
      () => ({
         id: params.id,
         title: params.title,
         excerpt: params.excerpt ?? "",
         imgHeader: params.imgHeader,
         imgThumb: params.imgThumb,
         chips: paramChips,
         tagText: params.tagText ?? "",
      }),
      [params.id, params.title, params.excerpt, params.imgHeader, params.imgThumb, params.tagText, paramChips],
   )
   // Displayed work
   const work = shown ?? opening
   const { id, title, excerpt, imgHeader, imgThumb, tagText } = work
   // Its position in the list (-1: not in it, no previous / next)
   const index = works.findIndex((post) => post.id === id)

   // Zoom transition from the list (no-op when ENABLE_ZOOM_TRANSITION is false)
   // Zoom state / styles; HEADER_HEIGHT is the target image height and the chips go to HEADER_HEIGHT + CHIPS_GAP.
   // After a previous / next, the back button zooms to the card of the shown work (scrolled into view behind the page)
   // Filmstrip busy check, set once the filmstrip hook exists (it needs zoom.swipeGesture): no close during a transition
   const isFilmBusy = useRef<() => boolean>(() => false)
   const zoom = useZoomTransition(params, HEADER_HEIGHT, HEADER_HEIGHT + CHIPS_GAP, {
      prepareClose: async () => {
         if (isFilmBusy.current()) return false
         if (!shown || shown.id === params.id) return null
         return { id: shown.id, rects: await revealWorkCard(shown.id) }
      },
   })

   // Page scroll view (scrolled to the top during previous / next)
   const scrollRef = useAnimatedRef<Animated.ScrollView>()
   // Latest works, read when the filmstrip swaps the work
   const worksRef = useRef(works)
   useEffect(() => {
      worksRef.current = works
   }, [works])
   // Previous / next transition
   const film = useWorkFilmstrip({
      index,
      count: works.length,
      enabled: zoom.isContentReady && index >= 0,
      headerHeight: HEADER_HEIGHT,
      scrollRef,
      edgeGesture: zoom.swipeGesture,
      // Old text hidden: show the new work, without its HTML until the end of the transition
      onSwap: (next) => {
         const post = worksRef.current[next]
         if (!post) return
         setIsNavigating(true)
         setShown(toWorkView(post))
      },
      onEnd: () => setIsNavigating(false),
   })
   useEffect(() => {
      isFilmBusy.current = film.isBusy
   }, [film.isBusy])
   // Stable "new work rendered" signal of the filmstrip
   const markSwapRendered = film.markSwapRendered

   // New work rendered: its text can come in (next frame: it is painted)
   useEffect(() => {
      if (!shown) return
      const frame = requestAnimationFrame(markSwapRendered)
      return () => cancelAnimationFrame(frame)
   }, [shown, markSwapRendered])

   // Neighbors prefetched (content + large image) so they show without waiting; next list page near the end
   useEffect(() => {
      if (index < 0) return
      for (const neighbor of [works[index - 1], works[index + 1]]) {
         if (!neighbor) continue
         prefetchAPI(...workDetailRequest(neighbor.id))
         const image = resizeImage(neighbor.feature_image, "w1000")
         if (image) Image.prefetch(image).catch(() => {})
      }
      if (hasMore && index >= works.length - 1 - LOAD_MORE_AHEAD) loadMoreWorks()
   }, [index, works, hasMore])

   // Works drawn in the filmstrip: the shown one and its neighbors
   const filmWorks = useMemo(() => {
      if (index < 0) return []
      const from = Math.max(0, index - FILM_NEIGHBORS)
      return works
         .slice(from, index + FILM_NEIGHBORS + 1)
         .map((post, offset) => ({ index: from + offset, work: toWorkView(post) }))
   }, [works, index])
   // Neighbors exist. Chevrons wait for the real header: mounted while the zoom overlay hides it, they faded in unseen
   // and then popped in with the header
   const hasPrevious = zoom.isHeaderShown && index > 0
   const hasNext = zoom.isHeaderShown && index >= 0 && index < works.length - 1

   // Chip flight: a pressed chip flies to the subtitle of the Works list filtered on it, then the page closes
   // Closes the screen (after the chip flight)
   const leave = useCallback(() => navigation.goBack(), [navigation])
   // Chip flight state / styles
   const flight = useChipFlight(leave)
   // Stable start function; the Works list must be visible behind the flying chip (hidden on Android while covered)
   const flightStart = flight.start
   const revealList = zoom.revealList
   const startFlight = useCallback(
      (chip: WorkTagChip, view: HostInstance | null) => {
         revealList()
         flightStart(chip, view)
      },
      [revealList, flightStart],
   )

   // City / year chips of the work: pressable with their filter data, plain labels otherwise ("City • Year")
   const chipData = work.chips
   const chips = useMemo(
      () =>
         chipData.length > 0
            ? chipData.map((chip) => ({
                 key: chip.slug,
                 label: chip.label,
                 accessibilityLabel: `Show the works ${chip.type === "year" ? "of" : "in"} ${chip.label}`,
                 onPress: (view: HostInstance | null) => startFlight(chip, view),
              }))
            : labelsToItems(tagText),
      [chipData, tagText, startFlight],
   )
   // Same chips without press, for the zoom transition overlay
   // Same chips without press
   const chipLabels = useMemo(() => chips.map(({ key, label }) => ({ key, label })), [chips])

   // Get content
   // Content request (cached, often already prefetched)
   const { data, isLoading, isError, refetch } = useAPI<GhostPostsResponse>(...workDetailRequest(id))
   // The loaded work
   const post = data?.posts?.[0]

   // expo-image does not retry a failed image (e.g. opened offline): the header image is mounted again (new key) once
   // the content loads again (Try again) or the connection comes back
   // Attempt number of the header image (its key)
   const [headerAttempt, setHeaderAttempt] = useState(0)
   // The header image failed to load
   const isHeaderFailed = useRef(false)
   // New attempt, only after a failure
   const retryHeader = useCallback(() => {
      if (!isHeaderFailed.current) return
      isHeaderFailed.current = false
      setHeaderAttempt((attempt) => attempt + 1)
   }, [])
   // Content loaded
   useEffect(() => {
      if (post) retryHeader()
   }, [post, retryHeader])
   // Back online
   useEffect(() => onlineManager.subscribe((isOnline) => isOnline && retryHeader()), [retryHeader])
   // Share handler, only when the post has a public url
   const onShare = post?.url ? () => shareLink(title, post.url!, "Share this work") : undefined

   // Layers, from the outside: chip-flight root > page fade > swipe gesture / zoom root > (native header | background)
   // + scroll content > overlays (zoom image, chips, in-screen bar); the chip flight overlay is last
   return (
      <View
         ref={flight.rootRef}
         collapsable={false}
         className="flex-1"
      >
         <Animated.View
            className="flex-1"
            style={flight.pageStyle}
         >
            <GestureDetector gesture={zoom.swipeGesture}>
               <Animated.View
                  ref={zoom.rootRef}
                  collapsable={false}
                  onLayout={zoom.onRootLayout}
                  className="flex-1"
                  style={zoom.swipeStyle}
               >
                  {/* Without the zoom transition: native header. With it: header drawn in the screen (see below) */}
                  {!zoom.active && (
                     <HeaderBack
                        onShare={onShare}
                        shareLabel="Share this work"
                     />
                  )}
                  {zoom.active && (
                     <Animated.View
                        pointerEvents="none"
                        className="absolute inset-0 bg-white dark:bg-neutral-950"
                        style={zoom.backgroundStyle}
                     />
                  )}
                  <Animated.ScrollView
                     ref={scrollRef}
                     className={zoom.active ? "relative w-full" : "relative w-full bg-white dark:bg-neutral-950"}
                  >
                     {/* Header: a horizontal swipe shows the previous / next work; hidden under the filmstrip */}
                     <GestureDetector gesture={film.gesture}>
                        <Animated.View style={film.headerStyle}>
                           {/* A background is needed: without it Android did not draw the image at the end of the zoom,
                            while the list is still drawn underneath (see useZoomTransition); the image covers it */}
                           <Animated.View
                              ref={zoom.headerRef}
                              collapsable={false}
                              className="bg-white dark:bg-neutral-950"
                              style={zoom.headerStyle}
                           >
                              <Image
                                 key={headerAttempt}
                                 source={imgHeader ? { uri: imgHeader } : placeholder}
                                 className="w-full"
                                 style={{ height: HEADER_HEIGHT }}
                                 placeholder={(zoom.enabled || shown) && imgThumb ? { uri: imgThumb } : placeholder}
                                 placeholderContentFit="cover"
                                 // After a previous / next the image is prefetched (memory): shown at once under the
                                 // filmstrip, which goes away once it is displayed (Android decodes it in a few frames)
                                 transition={shown ? 0 : 500}
                                 cachePolicy="memory-disk"
                                 onDisplay={film.markHeaderDisplayed}
                                 onError={() => {
                                    isHeaderFailed.current = true
                                 }}
                                 recyclingKey={id}
                                 accessible={false}
                              />
                              <TitleStrip
                                 title={title}
                                 size="header"
                                 isHeader
                              />
                              {hasPrevious && (
                                 <Animated.View
                                    entering={CHEVRON_FADE_IN}
                                    exiting={FadeOut}
                                    className="absolute bottom-0 left-0"
                                    style={{ width: HEADER_STRIP_SIDE, height: TITLE_STRIP_HEIGHT }}
                                 >
                                    <Pressable
                                       className="flex-1 items-center justify-center active:opacity-50"
                                       onPress={() => film.goTo(index - 1)}
                                       hitSlop={8}
                                       accessibilityRole="button"
                                       accessibilityLabel="Previous work"
                                    >
                                       <MaterialIcons
                                          name="chevron-left"
                                          size={NAV_CHEVRON_SIZE}
                                          color="white"
                                       />
                                    </Pressable>
                                 </Animated.View>
                              )}
                              {hasNext && (
                                 <Animated.View
                                    entering={CHEVRON_FADE_IN}
                                    exiting={FadeOut}
                                    className="absolute bottom-0 right-0"
                                    style={{ width: HEADER_STRIP_SIDE, height: TITLE_STRIP_HEIGHT }}
                                 >
                                    <Pressable
                                       className="flex-1 items-center justify-center active:opacity-50"
                                       onPress={() => film.goTo(index + 1)}
                                       hitSlop={8}
                                       accessibilityRole="button"
                                       accessibilityLabel="Next work"
                                    >
                                       <MaterialIcons
                                          name="chevron-right"
                                          size={NAV_CHEVRON_SIZE}
                                          color="white"
                                       />
                                    </Pressable>
                                 </Animated.View>
                              )}
                           </Animated.View>
                        </Animated.View>
                     </GestureDetector>
                     {/* Text of the work: leaves and comes in with the previous / next transition */}
                     <Animated.View style={film.contentStyle}>
                        {chips.length > 0 && (
                           <Animated.View style={[{ paddingTop: CHIPS_GAP }, zoom.chipsStyle]}>
                              <TagChips
                                 ref={zoom.chipsRef}
                                 items={chips}
                              />
                           </Animated.View>
                        )}
                        <Animated.View style={zoom.contentStyle}>
                           <View className="px-3 py-5">
                              <Text
                                 maxFontSizeMultiplier={2}
                                 className="text-lg text-center text-neutral-500 dark:text-neutral-400 leading-6"
                              >
                                 {excerpt}
                              </Text>
                           </View>

                           {(isLoading || isError) && (
                              <Loading
                                 key="loadingWorks"
                                 label="Loading Works"
                                 isError={isError}
                                 refetch={refetch}
                              />
                           )}

                           {/* Rendered once the zoom image is in place: building it during the animation dropped frames.
                            Same during a previous / next transition, then it fades in */}
                           {!isLoading && !isError && !!post && zoom.isContentReady && !isNavigating && (
                              <Animated.View entering={shown ? FadeIn.duration(250) : undefined}>
                                 <RenderHtml
                                    html={post.html}
                                    authors={post.authors}
                                    gallery={true}
                                    picturesPathname={picturesPathname}
                                 />
                              </Animated.View>
                           )}
                        </Animated.View>
                     </Animated.View>
                  </Animated.ScrollView>
                  {/* Previous / next: the header turns into a filmstrip of the neighbor works */}
                  {film.isReady && (
                     <WorkFilmstrip
                        works={filmWorks}
                        geometry={film.geometry}
                        f={film.f}
                        p={film.p}
                        filmY={film.filmY}
                        filmShown={film.filmShown}
                     />
                  )}
                  {zoom.enabled && (
                     <ZoomImage
                        style={zoom.overlayStyle}
                        uri={imgHeader}
                        thumbUri={imgThumb}
                        title={title}
                        progress={zoom.progress}
                     />
                  )}
                  {/* Zoom transition: the card chips move to their place under the header */}
                  {zoom.chipsEnabled && (
                     <Animated.View
                        pointerEvents="none"
                        style={zoom.chipsOverlayStyle}
                     >
                        <TagChips items={chipLabels} />
                     </Animated.View>
                  )}
                  {/* Zoom transition: the header fades with the content and follows the swipe-back */}
                  {zoom.active && (
                     <Animated.View
                        pointerEvents="box-none"
                        className="absolute inset-0"
                        style={zoom.chromeStyle}
                     >
                        <BackBar
                           onBack={zoom.goBack}
                           onShare={onShare}
                           shareLabel="Share this work"
                        />
                     </Animated.View>
                  )}
               </Animated.View>
            </GestureDetector>
         </Animated.View>
         {/* Chip flight: the pressed chip turns into the Works subtitle */}
         {!!flight.flyingChip && (
            <Animated.View
               pointerEvents="none"
               style={flight.overlayStyle}
            >
               <Animated.View
                  className="absolute inset-0 items-center justify-center"
                  style={flight.chipStyle}
               >
                  <Chip label={flight.flyingChip.label} />
               </Animated.View>
               <Animated.View
                  className="absolute inset-0 items-center justify-center"
                  style={flight.textStyle}
               >
                  <Text
                     className="text-[24px] font-marker text-black dark:text-white text-center"
                     maxFontSizeMultiplier={1.4}
                  >
                     {flight.flyingChip.label}
                  </Text>
               </Animated.View>
            </Animated.View>
         )}
      </View>
   )
}

export default WorkDetail
