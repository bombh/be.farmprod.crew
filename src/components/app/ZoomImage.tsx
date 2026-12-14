/**
 * ZoomImage.tsx
 *
 * Absolutely positioned image animated by useZoomTransition (Works list -> Work detail): the "flying" overlay that
 * grows from the card image to the header image (and back). Rendered by screens/WorkDetail.tsx with the overlay style
 * returned by the hook. The cached thumbnail (the w300 image already shown in the list) is used as placeholder to
 * avoid a flash while the large image loads. The title strip grows from the card size to the header size with the
 * transition progress (components/app/TitleStrip.tsx). It ignores touches (pointerEvents none).
 *
 * Props: style (animated position / size from the hook), uri (large image), thumbUri (placeholder), title (strip text,
 * strip hidden without it), progress (shared value 0 card -> 1 header, strip hidden without it), children (drawn over
 * the image, e.g. the shade of the filmstrip thumbnails in components/WorkFilmstrip.tsx).
 */

import { Image } from "expo-image" // Optimized image with placeholder and fade
import Animated from "react-native-reanimated" // Animated container (receives the animated style)
import type { SharedValue } from "react-native-reanimated" // Type of the progress prop
import type { ComponentProps, ReactNode } from "react" // Type of the style and children props
import useThemeColors from "@/src/hooks/useThemeColors" // Background color behind the image while loading
import { AnimatedTitleStrip } from "@/src/components/app/TitleStrip" // Title strip growing with the transition

// Props of the overlay
interface ZoomImageProps {
   // Animated style (absolute position and size) from useZoomTransition
   style?: ComponentProps<typeof Animated.View>["style"]
   // Large image of the work
   uri?: string
   // Small image already in cache, shown as placeholder
   thumbUri?: string
   // Work title shown on the strip
   title?: string
   // Zoom progress 0 (card) -> 1 (header)
   progress?: SharedValue<number>
   // Drawn over the image and the strip
   children?: ReactNode
}

// See header
const ZoomImage = ({ style, uri, thumbUri, title, progress, children }: ZoomImageProps) => {
   // Theme colors (imageBackground)
   const theme = useThemeColors()

   // Clipped container; transition=200 is the fade-in of the large image over the placeholder. Its size is animated:
   // on Android expo-image reloads the image at each new view size (blank, then a fade), unless it keeps the full image
   // (allowDownscaling false); kept in memory, read again at once
   return (
      <Animated.View
         pointerEvents="none"
         style={[{ overflow: "hidden", backgroundColor: theme.imageBackground }, style]}
      >
         <Image
            source={{ uri }}
            allowDownscaling={false}
            cachePolicy="memory-disk"
            placeholder={thumbUri ? { uri: thumbUri } : undefined}
            placeholderContentFit="cover"
            contentFit="cover"
            transition={200}
            className="w-full h-full"
            accessible={false}
         />
         {!!title && !!progress && (
            <AnimatedTitleStrip
               title={title}
               progress={progress}
            />
         )}
         {children}
      </Animated.View>
   )
}

export default ZoomImage
