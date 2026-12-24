import { describe, expect, it } from 'vitest'
import { COVERS, coverFor, WALLPAPERS, wallpaperById, wallpaperSource } from './art'
import { messages } from './i18n'

describe('art', () => {
  it('picks a cover deterministically from the known set', () => {
    expect(coverFor('Идиот')).toBe(coverFor('Идиот'))
    expect(COVERS).toContain(coverFor('Идиот'))
    expect(COVERS).toContain(coverFor('Обломов'))
  })

  it('varies the cover across different seeds', () => {
    const seen = new Set(['Идиот', 'Обломов', 'Мастер и Маргарита', 'Солярис'].map(coverFor))
    expect(seen.size).toBeGreaterThan(1)
  })

  it('resolves wallpapers by id', () => {
    for (const wallpaper of WALLPAPERS) expect(wallpaperById(wallpaper.id)).toBe(wallpaper.src)
    expect(wallpaperById(undefined)).toBeUndefined()
    expect(wallpaperById('nope')).toBeUndefined()
  })

  it('resolves built-in ids and user-supplied data URLs as wallpaper sources', () => {
    expect(wallpaperSource('garden')).toBe(WALLPAPERS[0].src)
    expect(wallpaperSource('data:image/jpeg;base64,custom')).toBe('data:image/jpeg;base64,custom')
    expect(wallpaperSource(undefined)).toBeUndefined()
    expect(wallpaperSource('nope')).toBeUndefined()
  })

  it('has Russian and English labels for every built-in wallpaper', () => {
    expect(WALLPAPERS.length).toBeGreaterThanOrEqual(20)
    for (const wallpaper of WALLPAPERS) {
      expect((messages.ru.wallpaper as Record<string, string>)[wallpaper.id]).toBeTruthy()
      expect((messages.en.wallpaper as Record<string, string>)[wallpaper.id]).toBeTruthy()
    }
  })
})
