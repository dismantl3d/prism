import { resolve } from 'node:path'
import { defineConfig } from 'electron-vite'
import react from '@vitejs/plugin-react'

const shared = { '@shared': resolve('src/shared') }

export default defineConfig({
  main: {
    resolve: { alias: shared }
  },
  preload: {
    resolve: { alias: shared },
    build: {
      // Sandboxed preload scripts must be CommonJS. `forms` runs in website tabs (password autofill);
      // `adblock` in every frame of the user's profiles (filter-list scriptlets).
      rolldownOptions: {
        input: { index: resolve('src/preload/index.ts'), forms: resolve('src/preload/forms.ts'), search: resolve('src/preload/search.ts'), adblock: resolve('src/preload/adblock.ts') },
        output: { format: 'cjs', entryFileNames: '[name].cjs' }
      }
    }
  },
  renderer: {
    resolve: { alias: shared },
    plugins: [react()]
  }
})
