import type { APIRoute } from 'astro'
import { searchDatabase } from '../../mcp/database.ts'
import { handleMcpRequest } from '../../mcp/http.ts'
import { ficha, filtrar } from '../data/consultas'

export const prerender = false

export const ALL: APIRoute = ({ request }) =>
  handleMcpRequest(request, (filters) => searchDatabase(filters, { ficha, filtrar }))
