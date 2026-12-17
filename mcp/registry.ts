import { load, type CheerioAPI } from 'cheerio'
import { ruta } from '../src/data/filtros.ts'
import {
  normalizeSearchText,
  registryOrigin,
  riskFor,
  riskLabels,
  type Filters,
  type Risk,
} from './server.ts'

interface ListingEntry {
  url: string
  company: string
  notifiedOn: string
  risk: Risk
  dataSummary: string
}

function readText(selection: ReturnType<CheerioAPI>) {
  const text = selection.clone()
  text.find('.etiquetas, .externo, .sr').remove()
  return text.text().replace(/\s+/gu, ' ').trim()
}

async function loadPage(url: string, fetchPage: typeof fetch, signal: AbortSignal) {
  const response = await fetchPage(url, {
    redirect: 'error',
    headers: { accept: 'text/html' },
    signal: AbortSignal.any([signal, AbortSignal.timeout(10_000)]),
  })
  if (!response.ok) throw new Error(`The public registry returned HTTP ${response.status} for ${url}`)
  return load(await response.text())
}

function readListing($: CheerioAPI): ListingEntry[] {
  if ($('#resultados #empty').length) return []
  const rows = $('#resultados #brechas > a.row')
  if (!rows.length) throw new Error('The public registry listing could not be read.')

  return rows
    .toArray()
    .map((row) => {
      const entry = $(row)
      const path = entry.attr('href') ?? ''
      const notifiedOn = entry.find('time').attr('datetime') ?? ''
      const company = readText(entry.find('.nombre'))
      const risk = riskFor(readText(entry.find('.risk')))
      if (!/^\/brecha\/[a-z\d]+-\d{4}-\d{2}-\d{2}\/$/.test(path) || !notifiedOn || !company || !risk) {
        throw new Error('An entry in the public registry listing could not be read.')
      }
      const dataSummary = readText(entry.find('.data'))
      return { url: registryOrigin + path, company, notifiedOn, risk, dataSummary }
    })
    .sort((a, b) => b.notifiedOn.localeCompare(a.notifiedOn) || a.url.localeCompare(b.url))
}

async function readNotice(entry: ListingEntry, fetchPage: typeof fetch, signal: AbortSignal) {
  const $ = await loadPage(entry.url, fetchPage, signal)
  const article = $('main article')
  const title = readText(article.find('h1'))
  const links = article.find('.sources a')
  if (!title || !links.length)
    throw new Error(`The public breach notice could not be read: ${entry.url}`)

  function section(heading: string) {
    const paragraph = article
      .find('h2')
      .filter((_, node) => readText($(node)) === heading)
      .next('p')
    if (!paragraph.length)
      throw new Error(`A section is missing from the public breach notice: ${entry.url}`)
    return readText(paragraph)
  }

  const sources = links.toArray().map((link) => {
    const href = $(link).attr('href')
    const url = href && URL.parse(href, entry.url)
    const title = readText($(link))
    if (!url || !['https:', 'http:'].includes(url.protocol) || !title) {
      throw new Error(`A source link could not be read in the public breach notice: ${entry.url}`)
    }
    return { title, url: url.href }
  })

  return {
    ...entry,
    title,
    scopePending: article.find('.meta .pendiente').length > 0,
    whatHappened: section('Qué pasó'),
    affectedData: section('Qué datos pudieron quedar expuestos'),
    response: section('Qué hizo la empresa'),
    advice: section('Qué puedes hacer'),
    sources,
  }
}

export async function searchNotices(filters: Filters, fetchPage: typeof fetch, signal: AbortSignal) {
  const { company, dateFrom, dateTo, risk, affectedData, limit, offset } = filters
  const companyQuery = normalizeSearchText(company ?? '')
  const dataQuery = normalizeSearchText(affectedData ?? '')
  const url = registryOrigin + ruta('brechas', { riesgo: risk && riskLabels[risk], q: affectedData })
  const entries = readListing(await loadPage(url, fetchPage, signal)).filter(
    (entry) =>
      normalizeSearchText(entry.company).includes(companyQuery) &&
      (!dateFrom || entry.notifiedOn >= dateFrom) &&
      (!dateTo || entry.notifiedOn <= dateTo) &&
      (!risk || entry.risk === risk),
  )

  // The site's text search also matches titles and company names. Check the actual data fields before paging.
  const candidates = dataQuery ? entries : entries.slice(offset, offset + limit)
  const notices: Awaited<ReturnType<typeof readNotice>>[] = []
  let skip = dataQuery ? offset : 0
  for (let index = 0; index < candidates.length;) {
    const batchSize = Math.min(4, skip + limit + 1 - notices.length)
    const batch = await Promise.all(
      candidates.slice(index, index + batchSize).map((entry) => readNotice(entry, fetchPage, signal)),
    )
    index += batchSize
    for (const notice of batch) {
      if (
        !normalizeSearchText(notice.dataSummary).includes(dataQuery) &&
        !normalizeSearchText(notice.affectedData).includes(dataQuery)
      ) {
        continue
      }
      if (skip > 0) {
        skip--
        continue
      }
      if (notices.length === limit) return { notices, nextOffset: offset + limit }
      notices.push(notice)
    }
  }
  return { notices, nextOffset: !dataQuery && offset + limit < entries.length ? offset + limit : null }
}
