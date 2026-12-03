import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { defineConfig } from 'vite'

// The API is the main CDC backend (VITE_API_BASE_URL, default https://cdcapi.onrender.com).
// On a laptop: VITE_API_BASE_URL=http://localhost:3001 npm run dev
export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: { port: 5174 },
})
