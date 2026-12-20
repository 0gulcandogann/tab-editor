import base from '../../src-tauri/tauri.conf.json?raw'
import windows from '../../src-tauri/tauri.windows.conf.json?raw'
import macos from '../../src-tauri/tauri.macos.conf.json?raw'
import linux from '../../src-tauri/tauri.linux.conf.json?raw'

test('every desktop window lets the page receive dropped files (Tauri native drag and drop is off)', () => {
  for (const [name, text] of Object.entries({ base, windows, macos, linux })) {
    const conf = JSON.parse(text) as { app?: { windows?: { dragDropEnabled?: boolean }[] } }
    const list = conf.app?.windows
    if (name === 'base' || list) {
      expect(list?.length, name).toBeGreaterThan(0)
      for (const w of list!) expect(w.dragDropEnabled, name).toBe(false)
    }
  }
})
