import type { APIRoute } from 'astro'
import { env } from 'cloudflare:workers'
import { ArgumentoInvalido, buscar, herramienta } from '../data/mcp'

export const prerender = false

// Servidor MCP sin sesiones: cada POST lleva un solo mensaje JSON-RPC y recibe su respuesta en JSON.
// El protocolo retiró los lotes en la versión 2025-06-18, la más antigua que se admite.
const versiones = ['2025-11-25', '2025-06-18']
const headers = { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' }

type Id = string | number | null
const resultado = (id: Id, result: object) => Response.json({ jsonrpc: '2.0', id, result }, { headers })
const error = (status: number, code: number, message: string, id: Id = null) =>
  Response.json({ jsonrpc: '2.0', id, error: { code, message } }, { status, headers })

export const ALL: APIRoute = async ({ request, url, site }) => {
  if (request.method !== 'POST')
    return new Response(null, { status: 405, headers: { ...headers, Allow: 'POST' } })
  const origen = request.headers.get('origin')
  if (origen !== null && origen !== url.origin) return error(403, -32600, 'Forbidden origin')
  const ip = request.headers.get('cf-connecting-ip') || 'local'
  if (!(await env.LIMITE_MCP.limit({ key: ip })).success)
    return error(429, -32600, 'Too many requests. Wait a minute and try again.')
  if (Number(request.headers.get('content-length')) > 65_536)
    return error(413, -32600, 'Request too large')

  let mensaje
  try {
    mensaje = await request.json()
  } catch {
    return error(400, -32700, 'Invalid JSON')
  }
  if (Array.isArray(mensaje)) return error(400, -32600, 'Send a single message per request, not a batch')
  if (mensaje?.jsonrpc !== '2.0') return error(400, -32600, 'Invalid JSON-RPC message')
  const version = request.headers.get('mcp-protocol-version')
  if (version && !versiones.includes(version))
    return error(400, -32600, `Unsupported protocol version. Supported: ${versiones.join(', ')}`)
  const { id, method, params } = mensaje
  // Las notificaciones no llevan id y las respuestas no llevan método: ninguna espera contestación.
  if (id === undefined || method === undefined) return new Response(null, { status: 202, headers })
  if (typeof id !== 'string' && typeof id !== 'number') return error(400, -32600, 'Invalid request id')

  if (method === 'initialize') {
    const pedida = params?.protocolVersion
    return resultado(id, {
      protocolVersion: versiones.includes(pedida) ? pedida : versiones[0],
      capabilities: { tools: {} },
      serverInfo: { name: 'brechas-es', title: 'brechas.es', version: '1.0.0' },
    })
  }
  if (method === 'ping') return resultado(id, {})
  if (method === 'tools/list') return resultado(id, { tools: [herramienta] })
  if (method !== 'tools/call') return error(200, -32601, 'Method not found', id)

  if (params?.name !== herramienta.name) return error(200, -32602, 'Unknown tool', id)
  const argumentos = params.arguments ?? {}
  if (typeof argumentos !== 'object' || Array.isArray(argumentos))
    return error(200, -32602, 'arguments must be an object', id)
  try {
    const datos = await buscar(argumentos, site!)
    return resultado(id, {
      structuredContent: datos,
      content: [{ type: 'text', text: JSON.stringify(datos) }],
    })
  } catch (motivo) {
    // Como resultado de la herramienta, el modelo lee el motivo y puede corregir la búsqueda.
    const text =
      motivo instanceof ArgumentoInvalido
        ? motivo.message
        : 'The register is not available right now. Try again later.'
    return resultado(id, { isError: true, content: [{ type: 'text', text }] })
  }
}
