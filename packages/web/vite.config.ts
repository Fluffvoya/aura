import { defineConfig } from 'vite'

// Keep framework and time-zone code stable across edits to the conversation UI.
export default defineConfig({
  build: {
    rollupOptions: {
      output: {
        manualChunks: {
          react: ['react', 'react-dom/client', 'react/jsx-runtime'],
          temporal: ['@js-temporal/polyfill']
        }
      }
    }
  }
})
