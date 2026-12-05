import { fileURLToPath } from 'node:url'
import { defineConfig, loadEnv } from 'vite'
import vue from '@vitejs/plugin-vue'

const envDir = fileURLToPath(new URL('.', import.meta.url))

export default defineConfig(({ mode }) => {
  const { APP_PORT } = loadEnv(mode, envDir, 'APP_')
  const port = Number(APP_PORT)
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error('请在对应端的环境配置中设置有效的 APP_PORT')
  }

  return {
    envDir,
    cacheDir: fileURLToPath(new URL(`./node_modules/.vite-${mode}`, import.meta.url)),
    plugins: [vue()],
    server: { port, strictPort: true },
    preview: { port, strictPort: true },
  }
})
