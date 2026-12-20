/** True inside the Tauri desktop app. Kept apart from desktop.ts so the browser build never loads Tauri code. */
export function isDesktop(win: Window = window): boolean {
  return '__TAURI_INTERNALS__' in win
}
