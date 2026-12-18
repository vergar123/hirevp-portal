// Is this request / browser a phone or tablet? Clocking in and out is for desktop and laptop browsers only.
// Server side we read the request headers; browser side we also look at touch + platform (iPadOS pretends to be a Mac).
// This is a house rule, not a security wall: a VP can switch a phone browser to "desktop site", which no website can fully detect.

const MOBILE_UA = /Android|iPhone|iPad|iPod|Mobile|Windows Phone|webOS|BlackBerry|IEMobile|Opera Mini|Silk|Kindle/i;

export const DESKTOP_ONLY_MESSAGE = "Please use a desktop or laptop computer to clock in, clock out or take a break. These are not available on a phone or tablet.";

export function isMobileRequest(h: { get(name: string): string | null }): boolean {
  if (h.get("sec-ch-ua-mobile") === "?1") return true;
  return MOBILE_UA.test(h.get("user-agent") ?? "");
}

export function isMobileBrowser(): boolean {
  if (typeof navigator === "undefined") return false;
  const nav = navigator as Navigator & { userAgentData?: { mobile?: boolean } };
  if (nav.userAgentData?.mobile === true) return true;
  if (MOBILE_UA.test(nav.userAgent)) return true;
  return nav.platform === "MacIntel" && nav.maxTouchPoints > 1; // iPad in "desktop" mode
}
