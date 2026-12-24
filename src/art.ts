import cover1 from './assets/art/sivu-cover-1.webp'
import cover2 from './assets/art/sivu-cover-2.webp'
import cover3 from './assets/art/sivu-cover-3.webp'
import cover4 from './assets/art/sivu-cover-4.webp'
import wallpaperAutumn from './assets/art/sivu-wallpaper-autumn.webp'
import wallpaperAurora from './assets/art/sivu-wallpaper-aurora.webp'
import wallpaperBamboo from './assets/art/sivu-wallpaper-bamboo.webp'
import wallpaperDunes from './assets/art/sivu-wallpaper-dunes.webp'
import wallpaperForest from './assets/art/sivu-wallpaper-forest.webp'
import wallpaperGarden from './assets/art/sivu-wallpaper-garden.webp'
import wallpaperHerbs from './assets/art/sivu-wallpaper-herbs.webp'
import wallpaperFireflies from './assets/art/sivu-wallpaper-fireflies.webp'
import wallpaperJungle from './assets/art/sivu-wallpaper-jungle.webp'
import wallpaperLake from './assets/art/sivu-wallpaper-lake.webp'
import wallpaperLavender from './assets/art/sivu-wallpaper-lavender.webp'
import wallpaperLibrary from './assets/art/sivu-wallpaper-library.webp'
import wallpaperMountains from './assets/art/sivu-wallpaper-mountains.webp'
import wallpaperPeonies from './assets/art/sivu-wallpaper-peonies.webp'
import wallpaperRain from './assets/art/sivu-wallpaper-rain.webp'
import wallpaperSakura from './assets/art/sivu-wallpaper-sakura.webp'
import wallpaperSea from './assets/art/sivu-wallpaper-sea.webp'
import wallpaperSnowforest from './assets/art/sivu-wallpaper-snowforest.webp'
import wallpaperStars from './assets/art/sivu-wallpaper-stars.webp'
import wallpaperSunflowers from './assets/art/sivu-wallpaper-sunflowers.webp'
import wallpaperSunset from './assets/art/sivu-wallpaper-sunset.webp'
import wallpaperWheat from './assets/art/sivu-wallpaper-wheat.webp'
import wallpaperWinter from './assets/art/sivu-wallpaper-winter.webp'

export interface Wallpaper {
  id: string
  src: string
}

export const WALLPAPERS: Wallpaper[] = [
  { id: 'garden', src: wallpaperGarden },
  { id: 'winter', src: wallpaperWinter },
  { id: 'stars', src: wallpaperStars },
  { id: 'forest', src: wallpaperForest },
  { id: 'autumn', src: wallpaperAutumn },
  { id: 'sea', src: wallpaperSea },
  { id: 'mountains', src: wallpaperMountains },
  { id: 'sakura', src: wallpaperSakura },
  { id: 'lavender', src: wallpaperLavender },
  { id: 'rain', src: wallpaperRain },
  { id: 'fireflies', src: wallpaperFireflies },
  { id: 'library', src: wallpaperLibrary },
  { id: 'aurora', src: wallpaperAurora },
  { id: 'dunes', src: wallpaperDunes },
  { id: 'jungle', src: wallpaperJungle },
  { id: 'bamboo', src: wallpaperBamboo },
  { id: 'lake', src: wallpaperLake },
  { id: 'sunflowers', src: wallpaperSunflowers },
  { id: 'snowforest', src: wallpaperSnowforest },
  { id: 'wheat', src: wallpaperWheat },
  { id: 'peonies', src: wallpaperPeonies },
  { id: 'herbs', src: wallpaperHerbs },
  { id: 'sunset', src: wallpaperSunset },
]

export const COVERS = [cover1, cover2, cover3, cover4]

function hash(seed: string): number {
  let h = 2166136261
  for (let i = 0; i < seed.length; i++) {
    h ^= seed.charCodeAt(i)
    h = Math.imul(h, 16777619)
  }
  return h >>> 0
}

export function wallpaperById(id?: string): string | undefined {
  return WALLPAPERS.find((w) => w.id === id)?.src
}

/** Built-in wallpaper id or the data URL of a user-supplied cabinet wallpaper. */
export function wallpaperSource(value?: string): string | undefined {
  if (!value) return undefined
  if (value.startsWith('data:image/')) return value
  return wallpaperById(value)
}

/** Deterministic placeholder cover for a book without a photo. */
export function coverFor(seed: string): string {
  return COVERS[hash(seed) % COVERS.length]
}
