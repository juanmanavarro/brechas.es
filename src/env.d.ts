declare module 'cloudflare:workers' {
  export const env: {
    DB: import('@cloudflare/workers-types').D1Database
    AVISOS: import('@cloudflare/workers-types').KVNamespace
    LIMITE: import('@cloudflare/workers-types').RateLimit
    LIMITE_MCP: import('@cloudflare/workers-types').RateLimit
  }
  export const waitUntil: (tarea: Promise<unknown>) => void
}
