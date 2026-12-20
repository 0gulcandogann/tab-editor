/** True inside the Tauri desktop app. Kept apart from desktop.ts so the browser build never loads Tauri code. */
export function isDesktop(win: Window = window): boolean {
  return '__TAURI_INTERNALS__' in win
}

export type DesktopPlatform = 'windows' | 'macos' | 'linux'

/** Which system the desktop app runs on, read from its web view (WebView2, WKWebView or WebKitGTK). */
export function desktopPlatform(userAgent: string = navigator.userAgent): DesktopPlatform {
  if (/Windows/i.test(userAgent)) return 'windows'
  if (/Macintosh|Mac OS X/i.test(userAgent)) return 'macos'
  return 'linux'
}
