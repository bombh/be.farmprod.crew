/**
 * VideoCard.tsx
 *
 * A YouTube / Vimeo video of the Ghost content (Ghost embed card), rendered by components/app/RenderHtml.tsx for the
 * cleaned <video> items of utils/html.ts. The video does not play in the app: the card shows its thumbnail with a round
 * play button, and a press opens it in the YouTube / Vimeo app when installed, else in the browser (getVideoLink +
 * openAppOrWeb, utils/links.ts). No native dependency (no WebView), same behaviour on iOS, Android and web.
 *
 * Thumbnail:
 * - YouTube: static URLs (getVideoThumbnails): maxresdefault first, hqdefault when it is missing (onError);
 * - Vimeo: no static URL, it comes from the Vimeo oEmbed API (`thumbnail_url`), fetched with TanStack Query so it is
 *   cached and persisted on disk like the other data (lib/queryClient.ts). Until then (or offline): the placeholder.
 *
 * Props: video (from getTagVideo, utils/html.ts).
 */

import { useState } from "react" // Index of the YouTube thumbnail in use
import { View, Pressable } from "react-native" // Layout, pressable card
import { Image } from "expo-image" // Thumbnail (placeholder, fade)
import { useQuery } from "@tanstack/react-query" // Cached Vimeo oEmbed request
import axios from "axios" // HTTP client
import MaterialIcons from "@react-native-vector-icons/material-icons" // Play icon
import useThemeColors from "@/src/hooks/useThemeColors" // Icon color
import { getVideoThumbnails, getVideoUrl, type Video } from "@/src/utils/html" // Video helpers
import { getVideoLink, openAppOrWeb } from "@/src/utils/links" // Opens the video app or the browser

// Local image shown while the thumbnail loads (same as the content pictures)
const placeholder = require("@/assets/images/placeholder.png")

// Vimeo oEmbed endpoint (public, no key; works for unlisted videos given their hash)
const VIMEO_OEMBED_URL = "https://vimeo.com/api/oembed.json"

// Used fields of the Vimeo oEmbed response
interface VimeoOEmbed {
   thumbnail_url?: string
}

// Provider names shown to screen readers
const PROVIDER_NAMES: Record<Video["provider"], string> = { youtube: "YouTube", vimeo: "Vimeo" }

// Props of the card
interface VideoCardProps {
   video: Video
}

// See header
export default function VideoCard({ video }: VideoCardProps) {
   // Theme colors
   const theme = useThemeColors()
   // YouTube thumbnails, best first, and the one in use (next one when it fails to load)
   const thumbnails = getVideoThumbnails(video)
   const [thumbnailIndex, setThumbnailIndex] = useState(0)

   // Vimeo thumbnail (oEmbed), only for Vimeo videos
   const { data: vimeo } = useQuery({
      queryKey: ["vimeo-oembed", video.id, video.hash],
      queryFn: async ({ signal }) => {
         const response = await axios.get<VimeoOEmbed>(VIMEO_OEMBED_URL, {
            params: { url: getVideoUrl(video), width: 1280 },
            signal,
         })
         return response.data
      },
      enabled: video.provider === "vimeo",
   })

   // Thumbnail URL, undefined while unknown (placeholder only)
   const thumbnail = video.provider === "vimeo" ? vimeo?.thumbnail_url : thumbnails[thumbnailIndex]

   return (
      <Pressable
         onPress={() => openAppOrWeb(getVideoLink(video))}
         className="w-full aspect-video mb-5 active:opacity-70"
         accessibilityRole="button"
         accessibilityLabel={`Play the video on ${PROVIDER_NAMES[video.provider]}`}
      >
         <Image
            className="w-full h-full"
            source={thumbnail ? { uri: thumbnail } : null}
            placeholder={placeholder}
            placeholderContentFit="cover"
            contentFit="cover"
            transition={500}
            onError={() => setThumbnailIndex((index) => Math.min(index + 1, thumbnails.length - 1))}
         />
         {/* Round play button centered on the thumbnail */}
         <View
            className="absolute inset-0 items-center justify-center"
            pointerEvents="none"
         >
            <View className="bg-black dark:bg-white w-16 h-16 rounded-full items-center justify-center">
               <MaterialIcons
                  name="play-arrow"
                  size={40}
                  color={theme.actionIcon}
               />
            </View>
         </View>
      </Pressable>
   )
}
