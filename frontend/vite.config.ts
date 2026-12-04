import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { fileURLToPath } from 'node:url'
import { defineConfig, loadEnv } from 'vite'

const backendUrl = process.env.BACKEND_URL ?? 'http://localhost:5000'

// https://vite.dev/config/
export default defineConfig(({ mode }) => {
  // The lab pages are available in `vite dev`, and in a production build only when VITE_ENABLE_LABS=true. The value is fixed at build time,
  // so a build without the labs does not contain them (see src/shared/buildFlags.ts).
  const labsEnabled = mode !== 'production' || loadEnv(mode, process.cwd(), 'VITE_').VITE_ENABLE_LABS === 'true'

  return {
    define: { __LABS_ENABLED__: JSON.stringify(labsEnabled) },
    plugins: [react(), tailwindcss()],
    server: {
      proxy: {
        '/api': { target: backendUrl, changeOrigin: true },
      },
      // The app imports the synthetic test data in /fixtures, which is outside the frontend folder.
      fs: {
        allow: [fileURLToPath(new URL('.', import.meta.url)), fileURLToPath(new URL('../fixtures', import.meta.url))],
      },
    },
  }
})
