import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js'
import { searchNotices } from './registry.ts'
import { createServer } from './server.ts'

await createServer((filters, signal) => searchNotices(filters, fetch, signal)).connect(
  new StdioServerTransport(),
)
