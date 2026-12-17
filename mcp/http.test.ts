import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js'
import type { Brecha } from '../src/data/registro.ts'
import { slug } from '../src/data/registro.ts'
import { searchDatabase } from './database.ts'
import { handleMcpRequest } from './http.ts'
import type { SearchNotices } from './server.ts'

const endpoint = new URL('https://brechas.es/mcp')
const notice: Brecha = {
  empresa: 'clinica',
  nombre: 'Clínica Norte',
  fecha: '2026-04-30',
  riesgo: 'Alto',
  resumen: 'Datos de pacientes',
  titulo: 'Aviso a pacientes',
  datos: 'Información clínica y teléfono.',
  revisar: '2026-05-07',
  hechos: 'La entidad publicó un aviso.',
  respuesta: 'Avisó a los pacientes.',
  consejo: 'Consulta el aviso.',
  revision: '2026-04-30',
  fuentes: [['Comunicado oficial', 'https://example.org/aviso']],
  ibex35: null,
  gran_empresa: 0,
  publica: null,
  participacion_publica: null,
}

test('exposes search_breaches via Streamable HTTP and returns public notices and sources', async (t) => {
  const rows: Brecha[] = [
    { ...notice, fecha: '2026-05-01' },
    { ...notice, empresa: 'otra', nombre: 'Otra clínica', fecha: '2026-04-30' },
    notice,
    { ...notice, fecha: '2026-04-20', titulo: 'Información clínica', datos: 'Correos.' },
    { ...notice, fecha: '2026-04-10', riesgo: 'Medio' },
    { ...notice, fecha: '2026-04-01', revisar: null },
  ]
  const search: SearchNotices = (filters) =>
    searchDatabase(filters, {
      filtrar: async () => rows,
      ficha: async (id) => {
        const brecha = rows.find((row) => slug(row) === id)
        return brecha ? { brecha, total: 1 } : null
      },
    })
  const client = new Client({ name: 'brechas-http-test', version: '1.0.0' })
  t.after(() => client.close())
  await client.connect(
    new StreamableHTTPClientTransport(endpoint, {
      fetch: (input, init) => handleMcpRequest(new Request(input, init), search),
    }),
  )

  const { tools } = await client.listTools()
  assert.deepEqual(
    tools.map((tool) => tool.name),
    ['search_breaches'],
  )
  const filters = {
    company: 'clinica norte',
    dateFrom: '2026-04-01',
    dateTo: '2026-04-30',
    risk: 'high',
    affectedData: 'informacion clinica',
    limit: 1,
  }
  const first = await client.callTool({ name: 'search_breaches', arguments: filters })
  assert.deepEqual(first.structuredContent, {
    notices: [
      {
        company: 'Clínica Norte',
        notifiedOn: '2026-04-30',
        risk: 'high',
        url: 'https://brechas.es/brecha/clinica-2026-04-30/',
        dataSummary: 'Datos de pacientes',
        title: 'Aviso a pacientes',
        scopePending: true,
        whatHappened: 'La entidad publicó un aviso.',
        affectedData: 'Información clínica y teléfono.',
        response: 'Avisó a los pacientes.',
        advice: 'Consulta el aviso.',
        sources: [{ title: 'Comunicado oficial', url: 'https://example.org/aviso' }],
      },
    ],
    nextOffset: 1,
  })
  const last = await client.callTool({ name: 'search_breaches', arguments: { ...filters, offset: 1 } })
  const result = last.structuredContent as Awaited<ReturnType<SearchNotices>>
  assert.equal(result.notices[0].notifiedOn, '2026-04-01')
  assert.equal(result.notices[0].scopePending, false)
  assert.equal(result.nextOffset, null)
})

test('rejects unexpected browser origins and uses JSON responses without a GET stream', async () => {
  const search: SearchNotices = async () => ({ notices: [], nextOffset: null })
  const outside = await handleMcpRequest(
    new Request(endpoint, {
      method: 'POST',
      headers: { origin: 'https://example.org' },
    }),
    search,
  )
  assert.equal(outside.status, 403)
  const stream = await handleMcpRequest(
    new Request(endpoint, {
      headers: { accept: 'text/event-stream' },
    }),
    search,
  )
  assert.equal(stream.status, 405)
  assert.equal(stream.headers.get('allow'), 'POST')
})
