import react from '@vitejs/plugin-react'
import { defineConfig } from 'vitest/config'

// https://vite.dev/config/
export default defineConfig({
  plugins: [react()],
  // 子路径部署：构建时给 VITE_BASE_PATH=/v3 → 资源挂到 /v3/assets/... （本地开发不给 = '/' 不变）
  base: process.env.VITE_BASE_PATH ? `${process.env.VITE_BASE_PATH}/` : '/',
  server: {
    proxy: {
      // 本机开发：前端 5173 → 后端 8000（uvicorn 需手动重启，见约定文档 §9）
      '/api': 'http://127.0.0.1:8000',
    },
  },
  test: {
    environment: 'jsdom',
    globals: true,
    setupFiles: './vitest.setup.ts',
    css: false,
  },
})
