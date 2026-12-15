/**
 * links.ts
 *
 * Opens the FARMPROD social links (Facebook, Instagram) in the native app when it is installed, else in the browser.
 * Used by the drawer social buttons (layouts/AppDrawer.tsx) and the expo photos button of the 20 years screen.
 *
 * - SOCIAL_LINKS: the links. `web` is the page URL; `app` the app deep link of each platform, taken from the App Links
 *   tags the sites publish themselves (`al:ios:url` / `al:android:url` of the page, checked December 2026).
 *   The Facebook page id is the current one (100063570647186): the old one (166003850137702) only works on the web.
 * - getVideoLink(video): the link of a YouTube / Vimeo video of the Ghost content (components/app/VideoCard.tsx).
 *   YouTube on iOS: the `youtube://` scheme of its app; elsewhere the page URL (youtube.com and vimeo.com are
 *   universal / app links of their apps).
 * - openAppOrWeb(link): tries the app deep link, then the web URL.
 *
 * Why it works without `canOpenURL`: `Linking.openURL` rejects when no installed app handles the URL (iOS: completion
 * handler fails; Android: no activity found), so the web URL is the fallback. `canOpenURL` would need the schemes
 * declared (iOS `LSApplicationQueriesSchemes`, Android `<queries>`), else it answers false and the app never opens.
 * The web URL is a second chance too: facebook.com and instagram.com are universal links (iOS) and verified app links
 * (Android) of their apps, so the system opens the app when it is installed, else the browser. On the web, the URL
 * opens directly.
 */

import { Linking, Platform } from "react-native" // Linking opens the URL; Platform picks the app link of the OS
import { getVideoUrl, type Video } from "@/src/utils/html" // Page URL of a video of the Ghost content

// A link: the web page, plus the app deep link of iOS / Android (none: the web URL only)
export type AppOrWebLink = {
   web: string
   app?: { ios?: string; android?: string }
}

// See header
export const SOCIAL_LINKS = {
   facebook: {
      web: "https://www.facebook.com/FarmProd",
      app: { ios: "fb://profile/100063570647186", android: "fb://profile/100063570647186" },
   },
   instagram: {
      web: "https://www.instagram.com/farmprod/",
      // Android: no scheme published, the web URL is a verified app link of Instagram (opens the app)
      app: { ios: "instagram://user?username=farmprod" },
   },
   // Photos of the 20 years expo (album of the Facebook page): no deep link, the web URL opens the app if installed
   expoAlbum: {
      web: "https://www.facebook.com/media/set/?set=a.903700701758943&type=3",
   },
} satisfies Record<string, AppOrWebLink>

// Link of a video of the Ghost content (see header)
export const getVideoLink = (video: Video): AppOrWebLink => {
   const web = getVideoUrl(video)
   if (video.provider === "youtube") {
      return { web, app: { ios: web.replace(/^https:\/\//, "youtube://") } }
   }
   return { web }
}

// Opens the app link of the current OS, falls back on the web URL (see header). Never throws
export const openAppOrWeb = async (link: AppOrWebLink) => {
   // App deep link of this OS (none on the web)
   const appUrl = Platform.OS === "ios" ? link.app?.ios : Platform.OS === "android" ? link.app?.android : undefined
   if (appUrl) {
      try {
         await Linking.openURL(appUrl)
         return
      } catch {
         // App not installed: web URL below
      }
   }
   try {
      await Linking.openURL(link.web)
   } catch {
      // Nothing can open it (no browser): nothing to do
   }
}
