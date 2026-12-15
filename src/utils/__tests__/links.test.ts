/**
 * links.test.ts
 *
 * Jest unit tests (jest-expo preset) of src/utils/links.ts, the social links (native app if installed, else web).
 * - openAppOrWeb: opens the app link of the current OS; when it is rejected (app not installed), opens the web URL;
 *   with no app link for the OS (or on the web), opens the web URL directly; never throws.
 * - SOCIAL_LINKS: the web URLs are https.
 * `Linking.openURL` is mocked; `Platform.OS` is switched per test.
 * Run with `npm test` (watch mode) or `npx jest --ci`.
 */

/* global describe, it, expect, jest, beforeEach, afterEach */
import { Linking, Platform } from "react-native" // Mocked openURL; OS switched per test
import { openAppOrWeb, SOCIAL_LINKS } from "@/src/utils/links" // Helpers under test

// OS of the test environment, restored after each test
const initialOS = Platform.OS

// Sets Platform.OS for one test
const setOS = (os: typeof Platform.OS) => {
   Object.defineProperty(Platform, "OS", { value: os, configurable: true })
}

// jest-expo already mocks Linking.openURL: spyOn returns that shared mock, so its calls and queued values are reset
beforeEach(() => {
   jest.mocked(Linking.openURL).mockReset()
})

afterEach(() => {
   setOS(initialOS)
})

describe("openAppOrWeb", () => {
   it("opens the iOS app link when the app is installed", async () => {
      setOS("ios")
      const openURL = jest.spyOn(Linking, "openURL").mockResolvedValue(undefined)
      await openAppOrWeb(SOCIAL_LINKS.instagram)
      expect(openURL).toHaveBeenCalledTimes(1)
      expect(openURL).toHaveBeenCalledWith("instagram://user?username=farmprod")
   })

   it("falls back on the web URL when the app is not installed", async () => {
      setOS("ios")
      const openURL = jest
         .spyOn(Linking, "openURL")
         .mockRejectedValueOnce(new Error("Unable to open URL"))
         .mockResolvedValue(undefined)
      await openAppOrWeb(SOCIAL_LINKS.facebook)
      expect(openURL).toHaveBeenNthCalledWith(1, "fb://profile/100063570647186")
      expect(openURL).toHaveBeenNthCalledWith(2, "https://www.facebook.com/FarmProd")
   })

   it("opens the web URL directly when the OS has no app link", async () => {
      setOS("android")
      const openURL = jest.spyOn(Linking, "openURL").mockResolvedValue(undefined)
      await openAppOrWeb(SOCIAL_LINKS.instagram)
      expect(openURL).toHaveBeenCalledTimes(1)
      expect(openURL).toHaveBeenCalledWith("https://www.instagram.com/farmprod/")
   })

   it("opens the web URL directly on the web", async () => {
      setOS("web")
      const openURL = jest.spyOn(Linking, "openURL").mockResolvedValue(undefined)
      await openAppOrWeb(SOCIAL_LINKS.facebook)
      expect(openURL).toHaveBeenCalledTimes(1)
      expect(openURL).toHaveBeenCalledWith("https://www.facebook.com/FarmProd")
   })

   it("never throws, even when nothing can open the link", async () => {
      setOS("android")
      jest.spyOn(Linking, "openURL").mockRejectedValue(new Error("No activity"))
      await expect(openAppOrWeb(SOCIAL_LINKS.facebook)).resolves.toBeUndefined()
   })
})

describe("SOCIAL_LINKS", () => {
   it("has https web URLs", () => {
      for (const link of Object.values(SOCIAL_LINKS)) {
         expect(link.web.startsWith("https://")).toBe(true)
      }
   })
})
