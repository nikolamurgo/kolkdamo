import { defineConfig, minimal2023Preset } from '@vite-pwa/assets-generator/config'

// Icons are generated from a full-bleed square so iOS/Android can apply their own mask.
// No padding or white background: the emerald square fills the whole icon.
export default defineConfig({
  headLinkOptions: { preset: '2023' },
  preset: {
    ...minimal2023Preset,
    transparent: { ...minimal2023Preset.transparent, padding: 0 },
    maskable: {
      ...minimal2023Preset.maskable,
      padding: 0,
      resizeOptions: { background: '#047857' },
    },
    apple: { ...minimal2023Preset.apple, padding: 0, resizeOptions: { background: '#047857' } },
  },
  images: ['public/app-icon.svg'],
})
