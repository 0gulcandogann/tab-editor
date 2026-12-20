import { desktopPlatform } from '../../src/io/isDesktop'

test('the platform is read from the web view user agent', () => {
  expect(desktopPlatform('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0 Safari/537.36 Edg/140.0')).toBe('windows')
  expect(desktopPlatform('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko)')).toBe('macos')
  expect(desktopPlatform('Mozilla/5.0 (X11; Ubuntu; Linux x86_64) AppleWebKit/605.1.15 (KHTML, like Gecko)')).toBe('linux')
  expect(desktopPlatform('something else')).toBe('linux')
})
