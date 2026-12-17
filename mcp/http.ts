import { WebStandardStreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js'
import { createServer, type SearchNotices } from './server.ts'

export async function handleMcpRequest(request: Request, searchNotices: SearchNotices) {
  const headers = { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' }
  const origin = request.headers.get('Origin')
  if (origin !== null && origin !== new URL(request.url).origin) {
    return Response.json(
      { jsonrpc: '2.0', error: { code: -32000, message: 'Forbidden origin' }, id: null },
      {
        status: 403,
        headers,
      },
    )
  }
  if (request.method !== 'POST') {
    return new Response(null, { status: 405, headers: { ...headers, Allow: 'POST' } })
  }

  const server = createServer(searchNotices)
  const transport = new WebStandardStreamableHTTPServerTransport({ enableJsonResponse: true })
  try {
    await server.connect(transport)
    const original = await transport.handleRequest(request)
    const response = new Response(original.body, original)
    for (const [name, value] of Object.entries(headers)) response.headers.set(name, value)
    return response
  } finally {
    await server.close()
  }
}
