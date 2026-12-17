import type { APIRoute } from 'astro'
import { recientesPorRevision } from '../data/consultas'
import { slug } from '../data/registro'

export const prerender = false

const escapar = (s: string) =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

const rfc822 = (iso: string) => {
  const fecha = new Date(iso + 'T00:00:00Z')
  return fecha.toUTCString()
}

export const GET: APIRoute = async ({ site }) => {
  const items = await recientesPorRevision(20)
  const actualizado = items.reduce((max, b) => (b.revision > max ? b.revision : max), '')
  const home = new URL('/', site).href
  const rssUrl = new URL('/rss.xml', site).href
  const xmlItems = items.map((b) => {
    const link = new URL('/brecha/' + slug(b) + '/', site).href
    const titulo = escapar(b.titulo)
    const descripcion = escapar(`${b.nombre} · Riesgo ${b.riesgo}. ${b.resumen}`)
    return `    <item>
      <title>${titulo}</title>
      <link>${escapar(link)}</link>
      <guid isPermaLink="true">${escapar(link)}</guid>
      <pubDate>${rfc822(b.revision)}</pubDate>
      <description>${descripcion}</description>
    </item>`
  })
  const xml =
    `<?xml version="1.0" encoding="UTF-8"?>\n` +
    `<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom">\n` +
    `  <channel>\n` +
    `    <title>${escapar('brechas.es · Registro de brechas de seguridad')}</title>\n` +
    `    <link>${escapar(home)}</link>\n` +
    `    <description>${escapar('Últimas brechas de seguridad y exposición de datos personales documentadas en España, ordenadas por la última revisión editorial.')}</description>\n` +
    `    <language>es-ES</language>\n` +
    `    <atom:link href="${escapar(rssUrl)}" rel="self" type="application/rss+xml" />\n` +
    (actualizado ? `    <lastBuildDate>${rfc822(actualizado)}</lastBuildDate>\n` : '') +
    xmlItems.join('\n') +
    `\n  </channel>\n</rss>`
  return new Response(xml, { headers: { 'Content-Type': 'application/rss+xml; charset=utf-8' } })
}
