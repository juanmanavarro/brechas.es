import { config } from './scripts/config.mjs'
import { bindings, defineConfig } from 'cf/config'
export default defineConfig({
  accountId: config.accountId,
  worker: {
    name: 'brechas-es',
    compatibilityDate: '2026-12-10',
    domains: config.zona ? ['brechas.es'] : [],
    workersDev: config.workersDevTemporal === true,
    previewUrls: false,
    observability: { enabled: false },
    assets: { runWorkerFirst: ['/api/*', '/mcp', '/mcp/'] },
    env: {
      ASSETS: bindings.assets(),
      DB: bindings.d1({ id: config.baseDatos }),
      AVISOS: bindings.kv({ id: config.namespace }),
      LIMITE: bindings.rateLimit({ namespace: '914327', simple: { limit: 5, period: 60 } }),
      LIMITE_MCP: bindings.rateLimit({ namespace: '914328', simple: { limit: 100, period: 60 } }),
    },
  },
})
