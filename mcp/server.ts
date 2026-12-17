import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { z } from 'zod'

export const registryOrigin = 'https://brechas.es'
export const riskLabels = { low: 'Bajo', medium: 'Medio', high: 'Alto', very_high: 'Muy alto' } as const
export type Risk = keyof typeof riskLabels
const riskLevels = Object.keys(riskLabels) as Risk[]
export const riskFor = (label: string) => riskLevels.find((level) => riskLabels[level] === label)
export const normalizeSearchText = (text: string) =>
  text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().trim()

const risk = z.enum(riskLevels)
const searchText = z
  .string()
  .trim()
  .min(1)
  .max(100)
  .refine(
    (value) => normalizeSearchText(value).length > 0,
    'Search text must contain more than whitespace and combining marks.',
  )
const filters = z
  .strictObject({
    company: searchText.optional().describe('Part of a company or organisation name.'),
    dateFrom: z.iso
      .date()
      .optional()
      .describe('Earliest notice or publication date, inclusive (YYYY-MM-DD).'),
    dateTo: z.iso
      .date()
      .optional()
      .describe('Latest notice or publication date, inclusive (YYYY-MM-DD).'),
    risk: risk.optional().describe('Editorial risk level estimated by brechas.es.'),
    affectedData: searchText
      .optional()
      .describe(
        'Text in the published description of affected data. Use Spanish terms such as DNI, IBAN or historia clínica.',
      ),
    limit: z
      .number()
      .int()
      .min(1)
      .max(20)
      .default(5)
      .describe('Maximum number of full notices to return.'),
    offset: z
      .number()
      .int()
      .min(0)
      .default(0)
      .describe('Number of matching notices to skip. Use nextOffset from the previous result.'),
  })
  .refine(({ dateFrom, dateTo }) => !dateFrom || !dateTo || dateFrom <= dateTo, {
    path: ['dateFrom'],
    message: 'dateFrom must be on or before dateTo.',
  })

const output = z.object({
  notices: z.array(
    z.object({
      url: z.httpUrl(),
      company: z.string(),
      notifiedOn: z.iso.date().describe('Date of the documented notice or publication.'),
      risk,
      dataSummary: z.string(),
      title: z.string(),
      scopePending: z
        .boolean()
        .describe('The register marks the scope of the data exposure as pending confirmation.'),
      whatHappened: z.string(),
      affectedData: z.string(),
      response: z.string(),
      advice: z.string(),
      sources: z.array(z.object({ title: z.string(), url: z.httpUrl() })),
    }),
  ),
  nextOffset: z.number().int().nullable(),
})

export type Filters = z.infer<typeof filters>
export type SearchNotices = (filters: Filters, signal: AbortSignal) => Promise<z.infer<typeof output>>

export function createServer(searchNotices: SearchNotices) {
  const server = new McpServer({ name: 'brechas-es', version: '1.0.0' })
  server.registerTool(
    'search_breaches',
    {
      title: 'Search public breach notices',
      description:
        'Search the public brechas.es register of documented data breaches affecting people in Spain. Combine optional filters and get the full notices with their public sources, newest notice first. Notice text and source titles are in their original language. The register covers a selection of publicly documented incidents.',
      inputSchema: filters,
      outputSchema: output,
      annotations: { readOnlyHint: true, openWorldHint: true },
    },
    async (args, { signal }) => {
      const result = await searchNotices(args, signal)
      return { structuredContent: result, content: [{ type: 'text', text: JSON.stringify(result) }] }
    },
  )
  return server
}
