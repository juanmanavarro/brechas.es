import { defineMiddleware } from 'astro:middleware'
import { waitUntil } from 'cloudflare:workers'

// Cloudflare aplica public/_headers solo a los archivos estáticos.
const cabeceras = {
  'Referrer-Policy': 'no-referrer',
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=(), payment=()',
}

async function politica(html: string) {
  const hashes = new Set<string>()
  for (const [, css] of html.matchAll(/<style>([\s\S]*?)<\/style>/g)) {
    const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(css))
    hashes.add(`'sha256-${btoa(String.fromCharCode(...new Uint8Array(hash)))}'`)
  }
  const estilos = ["'self'", ...[...hashes].sort()].join(' ')
  return `default-src 'self'; style-src ${estilos}; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'`
}

// Bot Fight Mode añade a cada página un script de 25 KB que solo se ejecuta si la política lleva
// un nonce. Se permite donde se reciben mensajes; en el resto, el navegador no llega a pedirlo.
// Se añade después de la caché para que dos visitantes nunca reciban la misma autorización.
function entregar(respuesta: Response, { pathname }: URL) {
  const csp = respuesta.headers.get('Content-Security-Policy')
  if (csp && pathname === '/avisar/') {
    const nonce = btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(16))))
    respuesta.headers.set('Content-Security-Policy', csp + `; script-src 'self' 'nonce-${nonce}'`)
    respuesta.headers.set('Cache-Control', 'private, max-age=60')
  }
  return respuesta
}

export const onRequest = defineMiddleware(async ({ isPrerendered, request, url }, next) => {
  if (
    isPrerendered ||
    !import.meta.env.PROD ||
    url.pathname.startsWith('/api/') ||
    /^\/mcp\/?$/.test(url.pathname)
  ) {
    return next()
  }
  if (
    /^\/(brecha|empresa)\/[a-z0-9-]+$/.test(url.pathname) ||
    /^\/(avisar|criterios|estadisticas|manifiesto)$/.test(url.pathname)
  ) {
    return new Response(null, { status: 301, headers: { Location: url.pathname + '/' + url.search } })
  }
  const busqueda = url.searchParams.has('q')
  const cache = (caches as unknown as { default: Cache }).default
  // Solo cuentan los parámetros que cambian la página (los filtros redirigen y orden la invierte).
  const clave = new URL(url)
  clave.search = ''
  for (const filtro of ['anio', 'riesgo', 'reiteradas'])
    if (url.searchParams.has(filtro)) clave.searchParams.set(filtro, '')
  if (url.searchParams.get('orden') === 'antiguas') clave.searchParams.set('orden', 'antiguas')
  // El HTML de la versión anterior puede apuntar a recursos que ya no existen.
  clave.searchParams.set('_build', import.meta.env.BRECHAS_BUILD)
  const guardada = !busqueda && request.method === 'GET' ? await cache.match(clave) : undefined
  if (guardada) return entregar(new Response(guardada.body, guardada), url)

  const original = await next()
  const html = original.headers.get('Content-Type')?.startsWith('text/html')
  const cuerpo = html ? await original.text() : original.body
  const respuesta = new Response(cuerpo, original)
  for (const [nombre, valor] of Object.entries(cabeceras)) respuesta.headers.set(nombre, valor)
  if (html) respuesta.headers.set('Content-Security-Policy', await politica(cuerpo as string))
  if (busqueda) respuesta.headers.set('Cache-Control', 'private, no-store')
  else if (request.method === 'GET' && respuesta.status === 200) {
    // Los cambios de la base de datos tardan cinco minutos como máximo en publicarse.
    respuesta.headers.set('Cache-Control', 'public, max-age=60, s-maxage=300')
    waitUntil(cache.put(clave, respuesta.clone()))
  }
  return entregar(respuesta, url)
})
