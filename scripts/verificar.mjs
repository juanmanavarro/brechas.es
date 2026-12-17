// Comprueba el registro y, si se indica una URL, el sitio publicado.
import { strict as assert } from 'node:assert'
import { accessSync } from 'node:fs'
import { leerRegistro } from './registro.mjs'
import { ruta } from '../src/data/filtros.ts'
import { graves, original, riesgos, slug } from '../src/data/registro.ts'
import {
  conMarca,
  descripcionBrecha,
  descripcionEmpresa,
  limites,
  tituloBrecha,
  tituloEmpresa,
} from '../src/data/textos.ts'

const { brechas, empresas, historial, fuentes } = leerRegistro()
const anios = [...new Set(brechas.map((b) => b.fecha.slice(0, 4)))]

for (const { id, sector, publica, participacion_publica } of empresas) {
  accessSync('public' + original(id))
  assert(historial.has(id), 'Empresa sin brechas: ' + id)
  assert(sector !== 'Administración' || publica, 'Falta la etiqueta del sector público en ' + id)
  assert(!publica || !participacion_publica, 'Etiquetas públicas incompatibles en ' + id)
}
const etiquetadas = new Set(
  empresas
    .filter((e) => e.ibex35 || e.gran_empresa || e.publica || e.participacion_publica)
    .map((e) => e.id),
)
const documentadas = new Set(fuentes.map(slug))
for (const caso of brechas) assert(documentadas.has(slug(caso)), 'Faltan fuentes en ' + slug(caso))
for (const { url } of fuentes) new URL(url)

// Sin recortes en Google ni textos repetidos entre páginas.
const titles = new Set()
const descriptions = new Set()
function verificarTextos(title, description, path) {
  assert(title && !titles.has(title), 'Título ausente o duplicado en ' + path)
  assert(description && !descriptions.has(description), 'Descripción ausente o duplicada en ' + path)
  assert(title.length <= limites.titulo, `Título de ${title.length} caracteres en ${path}`)
  assert(
    description.length <= limites.descripcion,
    `Descripción de ${description.length} caracteres en ${path}`,
  )
  titles.add(title)
  descriptions.add(description)
}
for (const b of brechas)
  verificarTextos(conMarca(tituloBrecha(b)), descripcionBrecha(b), `/brecha/${slug(b)}/`)
for (const { id, nombre } of empresas)
  verificarTextos(
    conMarca(tituloEmpresa(nombre)),
    descripcionEmpresa(nombre, historial.get(id)),
    `/empresa/${id}/`,
  )
console.log(brechas.length + ' brechas de ' + empresas.length + ' empresas')
// Avisa sin fallar: una revisión atrasada no debe impedir publicar.
const hoy = new Date().toISOString().slice(0, 10)
for (const caso of brechas.filter((b) => b.revisar).sort((a, b) => a.revisar.localeCompare(b.revisar)))
  console.log(
    (caso.revisar <= hoy ? '⚠ Toca revisar ' : 'Por confirmar: ') + slug(caso) + ' · ' + caso.revisar,
  )

// Las que destaca la portada: por riesgo y, dentro de cada nivel, las más recientes primero.
const desde = new Date(Date.now() - graves.dias * 864e5).toISOString().slice(0, 10)
const destacadas = graves.riesgos
  .flatMap((riesgo) => brechas.filter((b) => b.riesgo === riesgo && b.fecha >= desde))
  .slice(0, graves.cantidad)

const host = process.argv[2]
if (host) {
  const site = 'https://brechas.es'
  const pedir = (path) => fetch(new URL(path, host), { redirect: 'manual' })
  const contar = (html, patron) => html.match(patron)?.length ?? 0
  // Cada filtro tiene su lista de brechas y su lista de empresas.
  const filtradas = [
    [{}, brechas],
    ...anios.map((anio) => [{ anio }, brechas.filter((b) => b.fecha.startsWith(anio))]),
    ...riesgos
      .map((riesgo) => [{ riesgo }, brechas.filter((b) => b.riesgo === riesgo)])
      .filter(([, casos]) => casos.length),
  ]
  const listas = new Map([
    ['/', 10],
    ...filtradas.flatMap(([filtros, casos]) => [
      [ruta('brechas', filtros), casos.length],
      [ruta('empresas', filtros), new Set(casos.map((b) => b.empresa)).size],
    ]),
    ...empresas.map(({ id }) => [`/empresa/${id}/`, historial.get(id).length]),
  ])
  const paginas = [
    ...listas.keys(),
    ...brechas.map((b) => `/brecha/${slug(b)}/`),
    '/manifiesto/',
    '/criterios/',
    '/estadisticas/',
    '/avisar/',
  ]
  const seguridad = [
    'Content-Security-Policy',
    'Referrer-Policy',
    'X-Content-Type-Options',
    'X-Frame-Options',
    'Permissions-Policy',
  ]
  // Compara la política de las páginas sin los hashes ni el nonce propios de cada respuesta.
  const proteccion = (res) =>
    seguridad.map((nombre) =>
      res.headers.get(nombre)?.replace(/; script-src 'self' 'nonce-[^']+'| 'sha256-[^']+'/g, ''),
    )
  const criterios = await pedir('/criterios/')
  const referencia = proteccion(criterios)
  await criterios.body.cancel()
  assert(referencia.every(Boolean), 'Faltan cabeceras de seguridad')

  titles.clear()
  descriptions.clear()
  const robots = await pedir('/robots.txt')
  assert((await robots.text()).includes('Sitemap: ' + site + '/sitemap.xml'))
  // El nonce de Cloudflare ha de cambiar incluso cuando el HTML está en caché.
  const nonce = async () => {
    const res = await pedir('/avisar/')
    const valor = res.headers.get(seguridad[0]).match(/'nonce-([^']+)'/)?.[1]
    await res.body.cancel()
    assert(valor)
    return valor
  }
  assert.notEqual(await nonce(), await nonce())
  // Solo el formulario permite el script antibots.
  const portada = await pedir('/')
  assert(!portada.headers.get(seguridad[0]).includes('nonce-'))
  await portada.body.cancel()
  const sitemap = await pedir('/sitemap.xml')
  assert.equal(sitemap.status, 200)
  const urls = [...(await sitemap.text()).matchAll(/<loc>(.*?)<\/loc>/g)].map(([, url]) => url)
  assert.deepEqual(urls.sort(), paginas.map((path) => site + path).sort())
  const rss = await pedir('/rss.xml')
  assert.equal(rss.status, 200)
  assert.match(rss.headers.get('content-type') ?? '', /application\/rss\+xml/)
  const rssText = await rss.text()
  assert(rssText.includes('<rss'), '/rss.xml should contain <rss')
  assert(rssText.includes('application/rss+xml'), '/rss.xml should declare atom:link type')
  const rssItems = [...rssText.matchAll(/<item>/g)].length
  assert.equal(rssItems, Math.min(20, brechas.length), 'RSS item count')
  const image = await pedir('/registro.png')
  assert.equal(image.headers.get('content-type'), 'image/png')
  await image.body.cancel()
  const manifest = await pedir('/site.webmanifest')
  assert.equal(manifest.status, 200)
  const { icons } = await manifest.json()
  for (const path of ['/favicon.ico', ...icons.map((icon) => icon.src)]) {
    const icono = await pedir(path)
    assert.equal(icono.status, 200, path)
    assert.match(icono.headers.get('content-type'), /^image\//, path)
    await icono.body.cancel()
  }

  async function verificarPagina(path) {
    const res = await pedir(path)
    assert.equal(res.status, 200, path)
    const html = await res.text()
    assert.deepEqual(proteccion(res), referencia, 'Cabeceras de seguridad en ' + path)
    for (const [, css] of html.matchAll(/<style>([\s\S]*?)<\/style>/g)) {
      const hash = Buffer.from(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(css)))
      assert(
        res.headers.get(seguridad[0]).includes(hash.toString('base64')),
        'Estilo bloqueado en ' + path,
      )
    }
    assert(html.includes('lang="es"'), path)
    assert.equal(contar(html, /<h1\b/g), 1, path)
    assert(html.includes(`rel="canonical" href="${site + path}"`), path)
    assert(html.includes('rel="alternate" type="application/rss+xml"'), 'RSS discovery link in ' + path)
    assert(html.includes(`property="og:url" content="${site + path}"`), path)
    const imagen = path === '/' ? '/registro.png' : '/og' + path.slice(0, -1) + '.png'
    assert(html.includes(`property="og:image" content="${site + imagen}"`), path)
    assert(html.includes(`name="twitter:image" content="${site + imagen}"`), path)
    for (const tag of ['og:image:alt', 'twitter:title', 'twitter:description', 'twitter:image:alt'])
      assert(html.includes(`"${tag}" content="`), path)
    const preview = await pedir(imagen)
    assert.equal(preview.status, 200, imagen)
    assert.equal(preview.headers.get('content-type'), 'image/png', imagen)
    const bytes = Buffer.from(await preview.arrayBuffer())
    assert.equal(bytes.readUInt32BE(16), 1200, imagen)
    assert.equal(bytes.readUInt32BE(20), 630, imagen)
    assert(!html.includes('noindex'), path)
    // Una entidad de HTML, como &amp;, cuenta como un solo carácter.
    const leer = (patron) => html.match(patron)?.[1].replace(/&#?\w+;/g, '&')
    verificarTextos(leer(/<title>(.+?)<\/title>/), leer(/name="description" content="([^"]+)"/), path)
    const json = html.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/)?.[1]
    assert(json, path)
    const graph = JSON.parse(json)['@graph']
    const page = graph.find(
      (item) =>
        item.url === site + path && ['WebPage', 'CollectionPage', 'Article'].includes(item['@type']),
    )
    assert(page, path)
    if (path !== '/') {
      const trail = graph.find((item) => item['@type'] === 'BreadcrumbList')
      assert.equal(trail.itemListElement.at(-1).item, site + path)
    }
    if (path.startsWith('/brecha/')) {
      assert.equal(page['@type'], 'Article')
      assert(page.citation.length > 0, path)
      assert.equal(page.image, site + imagen)
      assert.match(page.dateModified, /^\d{4}-\d{2}-\d{2}$/)
      assert(html.includes('Fuentes'), path)
    }
    if (listas.has(path)) {
      const enlaces = path.startsWith('/empresas/') ? /href="\/empresa\//g : /href="\/brecha\//g
      const [cabecera, lista] = path === '/' ? html.split('id="registro"') : ['', html]
      assert.equal(contar(lista, enlaces), listas.get(path), path)
      if (path === '/')
        assert.deepEqual(
          [...cabecera.matchAll(/href="\/brecha\/([^/]+)\/"/g)].map(([, caso]) => caso),
          destacadas.map(slug),
          'Brechas destacadas en la portada',
        )
      assert.equal(page.mainEntity.itemListElement.length, listas.get(path), path)
    }
    const etiquetas = contar(html, /class="etiquetas"/g)
    const conEtiquetas = (b) => etiquetadas.has(b.empresa) || b.revisar
    const [, tipo, empresa] = path.match(/^\/(brecha|empresa)\/([a-z0-9]+)/) ?? []
    if (tipo === 'brecha') {
      const caso = brechas.find((b) => path === `/brecha/${slug(b)}/`)
      assert.equal(etiquetas, Number(!!conEtiquetas(caso)), path)
      assert.equal(contar(html, /class="etiqueta pendiente"/g), Number(!!caso.revisar), path)
    } else if (tipo === 'empresa') {
      // La empresa lleva las suyas en la cabecera y cada caso abierto, la de alcance por confirmar.
      const abiertos = historial.get(empresa).filter((b) => b.revisar).length
      assert.equal(etiquetas, Number(etiquetadas.has(empresa)) + abiertos, path)
    } else if (path === '/empresas/') assert.equal(etiquetas, etiquetadas.size, path)
    else if (path === '/brechas/') assert.equal(etiquetas, brechas.filter(conEtiquetas).length, path)
    if (path === '/estadisticas/') assert(page.mainEntity.license, path)
    if (path === '/manifiesto/') assert.equal(contar(html.split('<footer')[0], /<li\b/g), 8)
  }

  for (let i = 0; i < paginas.length; i += 4)
    await Promise.all(paginas.slice(i, i + 4).map(verificarPagina))

  // Cada combinación de filtros tiene una sola URL.
  const combinada = ruta('brechas', { anio: '2026', riesgo: 'Alto', q: 'dni' })
  for (const [origen, destino] of [
    ['/brechas/?anio=2026&riesgo=alto&q=dni', combinada],
    ['/brechas/riesgo-alto/2026/?q=dni', combinada],
    ['/empresas/?anio=&riesgo=&reiteradas=1&q=', ruta('empresas', { reiteradas: true })],
  ]) {
    const res = await pedir(origen)
    assert.equal(res.status, 301, origen)
    assert.equal(new URL(res.headers.get('location'), host).href, new URL(destino, host).href)
  }
  const busqueda = await (await pedir(combinada)).text()
  assert(busqueda.includes('noindex') && contar(busqueda, /href="\/brecha\//g) > 0)
  for (const path of ['/brechas/nada/', '/brecha/nada-2026-01-01/', '/empresa/nada/'])
    assert.equal((await pedir(path)).status, 404, path)

  // Servidor MCP: la búsqueda se compara con el registro.
  const mcp = (cuerpo, headers) =>
    fetch(new URL('/mcp', host), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...headers },
      body: JSON.stringify(cuerpo),
    })
  const llamar = async (method, params) =>
    (await (await mcp({ jsonrpc: '2.0', id: 1, method, params })).json()).result
  const buscar = (argumentos) => llamar('tools/call', { name: 'search_breaches', arguments: argumentos })

  const { tools } = await llamar('tools/list')
  assert.deepEqual(
    tools.map((tool) => tool.name),
    ['search_breaches'],
  )
  const [ultima] = brechas
  const { structuredContent: ficha } = await buscar({
    company: ultima.nombre.toUpperCase(),
    dateFrom: ultima.fecha,
    dateTo: ultima.fecha,
  })
  const [aviso] = ficha.notices
  assert.equal(aviso.url, `${site}/brecha/${slug(ultima)}/`)
  assert.equal(aviso.whatHappened, ultima.hechos)
  assert.equal(aviso.scopePending, !!ultima.revisar)
  assert.deepEqual(
    aviso.sources.map((fuente) => fuente.url),
    fuentes.filter((fuente) => slug(fuente) === slug(ultima)).map((fuente) => fuente.url),
  )
  const altas = brechas.filter((b) => b.riesgo === 'Alto')
  const { structuredContent: segunda } = await buscar({ risk: 'high', limit: 3, offset: 3 })
  assert.deepEqual(
    segunda.notices.map((b) => b.url),
    altas.slice(3, 6).map((b) => `${site}/brecha/${slug(b)}/`),
  )
  assert.equal(segunda.nextOffset, altas.length > 6 ? 6 : null)
  // La búsqueda no distingue las tildes.
  const [conTilde, sinTilde] = await Promise.all(
    ['teléfono', 'telefono'].map((affectedData) => buscar({ affectedData })),
  )
  assert(conTilde.structuredContent.notices.length > 0)
  assert.deepEqual(conTilde, sinTilde)
  for (const argumentos of [
    { dateFrom: '2026-02-30' },
    { dateFrom: '2026-05-01', dateTo: '2026-04-01' },
    { company: '\u0301' },
    { limit: 21 },
    { riesgo: 'Alto' },
  ])
    assert((await buscar(argumentos)).isError, JSON.stringify(argumentos))
  // Las versiones anteriores del protocolo empiezan con initialize.
  for (const version of ['2025-11-25', '2025-06-18', '2025-03-26', '2024-11-05']) {
    assert.equal((await llamar('initialize', { protocolVersion: version })).protocolVersion, version)
    const lista = { jsonrpc: '2.0', id: 1, method: 'tools/list' }
    assert.equal((await mcp(lista, { 'MCP-Protocol-Version': version })).status, 200, version)
  }
  // Desde la 2026-07-28 cada petición lleva su versión en el cuerpo y en las cabeceras.
  const actual = (method, version = '2026-07-28', cabeceras = {}, params = {}) => {
    const _meta = {
      'io.modelcontextprotocol/protocolVersion': version,
      'io.modelcontextprotocol/clientCapabilities': {},
    }
    return mcp(
      { jsonrpc: '2.0', id: 1, method, params: { ...params, _meta } },
      { 'MCP-Protocol-Version': version, 'Mcp-Method': method, ...cabeceras },
    )
  }
  const { result: servidor } = await (await actual('server/discover')).json()
  assert.deepEqual(servidor.supportedVersions, ['2026-07-28'])
  const llamada = await actual(
    'tools/call',
    '2026-07-28',
    { 'Mcp-Name': 'search_breaches' },
    { name: 'search_breaches', arguments: { limit: 1 } },
  )
  const { result: nueva } = await llamada.json()
  assert.equal(nueva.resultType, 'complete')
  assert.equal(nueva.structuredContent.notices.length, 1)
  for (const [respuesta, status, code] of [
    [await actual('server/discover', '2999-01-01'), 400, -32022],
    [await actual('tools/list', '2026-07-28', { 'Mcp-Method': 'ping' }), 400, -32020],
    [await actual('ping'), 404, -32601],
  ]) {
    assert.equal(respuesta.status, status)
    assert.equal((await respuesta.json()).error.code, code)
  }
  const ping = { jsonrpc: '2.0', id: 1, method: 'ping' }
  assert.equal((await (await mcp([ping, ping])).json()).length, 2, 'Lote de mensajes en /mcp')
  assert.equal((await mcp(Array(11).fill(ping))).status, 400, 'Lote demasiado grande en /mcp')
  assert.equal((await mcp({ jsonrpc: '2.0', method: 'notifications/initialized' })).status, 202)
  const web = await mcp(ping, { Origin: 'https://example.org' })
  assert.equal(web.headers.get('access-control-allow-origin'), '*')
  assert.equal((await pedir('/mcp')).status, 405)
  console.log(paginas.length + ' páginas verificadas en ' + host)
}
