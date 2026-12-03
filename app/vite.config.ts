import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// GitHub Pages 주소가 https://<계정>.github.io/hermes-guide-chatbot/ 이므로 base를 저장소 이름으로 둔다
export default defineConfig({
  base: process.env.PAGES_BASE ?? '/hermes-guide-chatbot/',
  plugins: [react()],
})
