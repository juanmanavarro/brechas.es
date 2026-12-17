import assert from 'node:assert/strict'
import { test, type TestContext } from 'node:test'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js'
import { searchNotices } from './registry.ts'
import { createServer } from './server.ts'

const source = { title: 'Comunicado oficial', url: 'https://example.org/aviso?a=1&b=2' }
const firstPath = '/brecha/clinica-2026-04-30/'
const secondPath = '/brecha/clinica-2026-04-01/'

function row(
  path: string,
  company: string,
  date: string,
  risk = 'Alto',
  summary = 'Datos de pacientes',
) {
  return `<a class="row" href="${path}"><time datetime="${date}"></time>
    <strong><span class="nombre">${company} <span class="etiquetas">Organismo público</span></span></strong>
    <span class="data">${summary}</span><span class="risk">${risk}</span></a>`
}

const listing = (...rows: string[]) =>
  `<div id="resultados"><div id="brechas">${rows.join('')}</div></div>`

function detail(affectedData = 'Información clínica y teléfono.', pending = true) {
  return `<main><article><div class="meta">${pending ? '<a class="pendiente">Alcance por confirmar</a>' : ''}</div>
    <h1>Aviso a pacientes</h1>
    <h2>Qué pasó</h2><p>La entidad publicó un aviso.</p>
    <h2>Qué datos pudieron quedar expuestos</h2><p>${affectedData}</p>
    <h2>Qué hizo la empresa</h2><p>Avisó a los pacientes.</p>
    <h2>Qué puedes hacer</h2><p>Consulta el aviso.</p><p>Llama al 017.</p>
    <h2>Fuentes</h2><ul class="sources"><li><a href="https://example.org/aviso?a=1&amp;b=2">
      Comunicado oficial<span class="externo"> ↗</span><span class="sr"> (se abre en una pestaña nueva)</span>
    </a></li><li><a href="https://example.net/noticia">Noticia</a></li></ul></article></main>`
}

async function connect(t: TestContext, pages: Record<string, string | Response> = {}) {
  const fetchPage: typeof fetch = async (input) => {
    const url = new URL(String(input))
    const page = url.origin === 'https://brechas.es' && pages[url.pathname + url.search]
    return typeof page === 'string'
      ? new Response(page, { headers: { 'content-type': 'text/html' } })
      : page || new Response(null, { status: 404 })
  }
  const server = createServer((filters, signal) => searchNotices(filters, fetchPage, signal))
  const client = new Client({ name: 'brechas-test', version: '1.0.0' })
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair()
  t.after(() => Promise.all([client.close(), server.close()]))
  await server.connect(serverTransport)
  await client.connect(clientTransport)
  return client
}

async function search(client: Client, args: Record<string, unknown>) {
  const result = await client.callTool({ name: 'search_breaches', arguments: args })
  assert.equal(result.isError, undefined)
  assert.ok(result.structuredContent)
  return result.structuredContent as Awaited<ReturnType<typeof searchNotices>>
}

test('registers a single read-only tool with English filters', async (t) => {
  const client = await connect(t)
  const { tools } = await client.listTools()
  assert.deepEqual(
    tools.map((tool) => tool.name),
    ['search_breaches'],
  )
  assert.equal(tools[0].annotations?.readOnlyHint, true)
  assert.deepEqual(Object.keys(tools[0].inputSchema.properties ?? {}).sort(), [
    'affectedData',
    'company',
    'dateFrom',
    'dateTo',
    'limit',
    'offset',
    'risk',
  ])
})

test('combines company, inclusive notice dates, risk and affected data before returning full notices', async (t) => {
  const falsePositive = '/brecha/clinica-2026-04-16/'
  const client = await connect(t, {
    '/brechas/riesgo-alto/?q=informacion+clinica': listing(
      row('/brecha/clinica-2026-05-01/', 'Clínica Norte', '2026-05-01'),
      row(firstPath, 'Clínica Norte', '2026-04-30'),
      row('/brecha/otra-2026-04-20/', 'Otra clínica', '2026-04-20'),
      row(falsePositive, 'Clínica Norte', '2026-04-16'),
      row('/brecha/clinica-2026-04-10/', 'Clínica Norte', '2026-04-10', 'Medio'),
      row(secondPath, 'Clínica Norte', '2026-04-01'),
      row('/brecha/clinica-2026-03-31/', 'Clínica Norte', '2026-03-31'),
    ),
    [firstPath]: detail(),
    [falsePositive]: detail('Correo electrónico.'),
    [secondPath]: detail('Información clínica.', false),
  })
  const { notices, nextOffset } = await search(client, {
    company: 'clinica norte',
    dateFrom: '2026-04-01',
    dateTo: '2026-04-30',
    risk: 'high',
    affectedData: 'informacion clinica',
  })
  assert.equal(notices.length, 2)
  assert.deepEqual(notices[0], {
    url: 'https://brechas.es/brecha/clinica-2026-04-30/',
    company: 'Clínica Norte',
    notifiedOn: '2026-04-30',
    risk: 'high',
    title: 'Aviso a pacientes',
    dataSummary: 'Datos de pacientes',
    scopePending: true,
    whatHappened: 'La entidad publicó un aviso.',
    affectedData: 'Información clínica y teléfono.',
    response: 'Avisó a los pacientes.',
    advice: 'Consulta el aviso.',
    sources: [source, { title: 'Noticia', url: 'https://example.net/noticia' }],
  })
  assert.equal(notices[1].notifiedOn, '2026-04-01')
  assert.equal(notices[1].scopePending, false)
  assert.equal(nextOffset, null)
})

test('paginates matches and omits the next offset when the page is final', async (t) => {
  const client = await connect(t, {
    '/brechas/': listing(
      row(secondPath, 'Clínica Norte', '2026-04-01'),
      row(firstPath, 'Clínica Norte', '2026-04-30'),
    ),
    [firstPath]: detail(),
    [secondPath]: detail(),
  })
  const first = await search(client, { limit: 1 })
  assert.equal(first.nextOffset, 1)
  assert.deepEqual(
    first.notices.map((notice) => notice.notifiedOn),
    ['2026-04-30'],
  )
  const last = await search(client, { limit: 1, offset: 1 })
  assert.equal(last.nextOffset, null)
  assert.deepEqual(
    last.notices.map((notice) => notice.notifiedOn),
    ['2026-04-01'],
  )
})

test('returns an empty page for an empty public listing', async (t) => {
  const client = await connect(t, {
    '/brechas/?q=pasaporte': '<div id="resultados"><div id="empty">Sin resultados</div></div>',
  })
  const result = await search(client, { affectedData: 'pasaporte' })
  assert.deepEqual(result, { notices: [], nextOffset: null })
})

test('stops reading affected-data candidates once the page and next offset are known', async (t) => {
  const unavailable = '/brecha/otra-2026-03-31/'
  const client = await connect(t, {
    '/brechas/?q=informacion+clinica': listing(
      row(firstPath, 'Clínica Norte', '2026-04-30'),
      row(secondPath, 'Clínica Norte', '2026-04-01'),
      row(unavailable, 'Otra clínica', '2026-03-31'),
    ),
    [firstPath]: detail(),
    [secondPath]: detail(),
    [unavailable]: new Response(null, { status: 503 }),
  })
  const result = await search(client, { affectedData: 'informacion clinica', limit: 1 })
  assert.equal(result.nextOffset, 1)
  assert.deepEqual(
    result.notices.map((notice) => notice.notifiedOn),
    ['2026-04-30'],
  )
})

test('rejects invalid calendar dates and reversed date ranges', async (t) => {
  const client = await connect(t)
  for (const args of [{ dateFrom: '2026-02-30' }, { dateFrom: '2026-05-01', dateTo: '2026-04-01' }]) {
    const result = await client.callTool({ name: 'search_breaches', arguments: args })
    assert.equal(result.isError, true)
    assert.match(JSON.stringify(result.content), /dateFrom|date from/i)
  }
})

test('rejects search text that becomes empty after accent normalization', async (t) => {
  const page = listing(row(firstPath, 'Clínica Norte', '2026-04-30'))
  const client = await connect(t, {
    '/brechas/': page,
    '/brechas/?q=%CC%81': page,
    [firstPath]: detail(),
  })
  for (const field of ['company', 'affectedData']) {
    const result = await client.callTool({ name: 'search_breaches', arguments: { [field]: '\u0301' } })
    assert.equal(result.isError, true)
    assert.match(JSON.stringify(result.content), /search text/i)
  }
})

test('reports upstream errors as MCP errors', async (t) => {
  const client = await connect(t, { '/brechas/': new Response(null, { status: 503 }) })
  const result = await client.callTool({ name: 'search_breaches' })
  assert.equal(result.isError, true)
  assert.match(JSON.stringify(result.content), /503/)
})
