import type { ficha, filtrar } from '../src/data/consultas.ts'
import { slug } from '../src/data/registro.ts'
import {
  normalizeSearchText,
  registryOrigin,
  riskFor,
  riskLabels,
  type Filters,
  type SearchNotices,
} from './server.ts'

export async function searchDatabase(
  { company, dateFrom, dateTo, risk, affectedData, limit, offset }: Filters,
  registry: { ficha: typeof ficha; filtrar: typeof filtrar },
): ReturnType<SearchNotices> {
  const companyQuery = normalizeSearchText(company ?? '')
  const dataQuery = normalizeSearchText(affectedData ?? '')
  const riesgo = risk && riskLabels[risk]
  const entries = (await registry.filtrar({ riesgo })).filter(
    (entry) =>
      normalizeSearchText(entry.nombre).includes(companyQuery) &&
      (!dateFrom || entry.fecha >= dateFrom) &&
      (!dateTo || entry.fecha <= dateTo) &&
      (!riesgo || entry.riesgo === riesgo) &&
      (normalizeSearchText(entry.resumen).includes(dataQuery) ||
        normalizeSearchText(entry.datos).includes(dataQuery)),
  )
  const page = entries.slice(offset, offset + limit)
  const notices: Awaited<ReturnType<SearchNotices>>['notices'] = []

  // Keep the number of simultaneous D1 connections below the Workers limit.
  for (let index = 0; index < page.length; index += 4) {
    const records = await Promise.all(
      page.slice(index, index + 4).map((entry) => registry.ficha(slug(entry))),
    )
    for (const record of records) {
      if (!record) throw new Error('A public breach notice changed during the search. Please retry.')
      const { brecha } = record
      const risk = riskFor(brecha.riesgo)
      if (!risk) throw new Error('A public breach notice has an unknown risk level.')
      notices.push({
        url: `${registryOrigin}/brecha/${slug(brecha)}/`,
        company: brecha.nombre,
        notifiedOn: brecha.fecha,
        risk,
        dataSummary: brecha.resumen,
        title: brecha.titulo,
        scopePending: Boolean(brecha.revisar),
        whatHappened: brecha.hechos,
        affectedData: brecha.datos,
        response: brecha.respuesta,
        advice: brecha.consejo,
        sources: brecha.fuentes.map(([title, url]) => ({ title, url })),
      })
    }
  }

  return { notices, nextOffset: offset + limit < entries.length ? offset + limit : null }
}
