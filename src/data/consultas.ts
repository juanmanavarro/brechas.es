import { env } from 'cloudflare:workers'
import type { Filtros } from './filtros'
import { graves, type Brecha, type Empresa, type Resumen, type Distintivos } from './registro'

const distintivos = 'e.ibex35, e.gran_empresa, e.publica, e.participacion_publica'
const columnas = `b.empresa, e.nombre, ${distintivos}, b.fecha, b.riesgo, b.resumen, b.titulo, b.datos, b.revisar`
const tablas = 'brechas b JOIN empresas e ON e.id = b.empresa'
export const normalizar = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().trim()

export async function totales() {
  const fila = await env.DB.prepare(
    'SELECT count(*) brechas, count(DISTINCT empresa) empresas, max(revision) revision FROM brechas',
  ).first<{ brechas: number; empresas: number; revision: string }>()
  return fila!
}

export async function ultimas(cantidad: number) {
  const { results } = await env.DB.prepare(
    `SELECT ${columnas} FROM ${tablas} ORDER BY b.fecha DESC, b.empresa LIMIT ?`,
  )
    .bind(cantidad)
    .all<Resumen>()
  return results
}

/** Las de mayor riesgo del último mes. Con el mismo riesgo, primero la más reciente. */
export async function masGraves() {
  const { riesgos, dias, cantidad } = graves
  const { results } = await env.DB.prepare(
    `SELECT ${columnas} FROM ${tablas}
     WHERE b.riesgo IN (?1, ?2) AND b.fecha >= date('now', ?3)
     ORDER BY b.riesgo = ?1 DESC, b.fecha DESC, b.empresa LIMIT ?4`,
  )
    .bind(...riesgos, `-${dias} days`, cantidad)
    .all<Resumen>()
  return results
}

export async function recientesPorRevision(cantidad: number) {
  const { results } = await env.DB.prepare(
    `SELECT ${columnas}, b.revision FROM ${tablas} ORDER BY b.revision DESC, b.fecha DESC, b.empresa LIMIT ?`,
  )
    .bind(cantidad)
    .all<Resumen & { revision: string }>()
  return results
}

export async function anios() {
  const { results } = await env.DB.prepare(
    'SELECT DISTINCT substr(fecha, 1, 4) anio FROM brechas ORDER BY anio DESC',
  ).all<{ anio: string }>()
  return results.map((fila) => fila.anio)
}

export async function filtrar({ anio, riesgo, reiteradas, q, antiguas }: Filtros) {
  const orden = antiguas ? 'ASC' : 'DESC'
  const { results } = await env.DB.prepare(
    `SELECT ${columnas} FROM ${tablas}
     WHERE (?1 IS NULL OR substr(b.fecha, 1, 4) = ?1)
       AND (?2 IS NULL OR b.riesgo = ?2)
       AND (NOT ?3 OR (SELECT count(*) FROM brechas o WHERE o.empresa = b.empresa) > 1)
     ORDER BY b.fecha ${orden}, b.empresa`,
  )
    .bind(anio ?? null, riesgo ?? null, reiteradas ? 1 : 0)
    .all<Resumen>()
  if (!q) return results
  // SQLite no ignora las tildes al comparar, así que el texto se busca aquí.
  const texto = normalizar(q)
  return results.filter((b) =>
    normalizar([b.nombre, b.empresa, b.resumen, b.datos, b.titulo].join(' ')).includes(texto),
  )
}

/** Empresas con su recuento completo, también cuando la lista está filtrada. */
export async function empresas(ids?: Set<string>) {
  const { results } = await env.DB.prepare(
    `SELECT e.id, e.nombre, ${distintivos}, count(*) brechas, max(b.fecha) ultima
     FROM ${tablas} GROUP BY e.id`,
  ).all<Empresa>()
  return results
    .filter((e) => !ids || ids.has(e.id))
    .sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'))
}

export async function ficha(slug: string) {
  const [, empresa, fecha] = /^([a-z0-9]+)-(\d{4}-\d\d-\d\d)$/.exec(slug) ?? []
  if (!empresa || !fecha) return null
  const [brecha, fuentes, total] = await env.DB.batch<any>([
    env.DB.prepare(
      `SELECT b.*, e.nombre, ${distintivos} FROM ${tablas} WHERE b.empresa = ? AND b.fecha = ?`,
    ).bind(empresa, fecha),
    env.DB.prepare(
      'SELECT titulo, url FROM fuentes WHERE empresa = ? AND fecha = ? ORDER BY orden',
    ).bind(empresa, fecha),
    env.DB.prepare('SELECT count(*) total FROM brechas WHERE empresa = ?').bind(empresa),
  ])
  if (!brecha.results.length) return null
  return {
    brecha: {
      ...brecha.results[0],
      fuentes: fuentes.results.map((f: { titulo: string; url: string }) => [f.titulo, f.url]),
    } as Brecha,
    total: total.results[0].total as number,
  }
}

/** Varias fichas completas en una sola consulta, en el orden pedido. */
export async function fichas(casos: Pick<Resumen, 'empresa' | 'fecha'>[]) {
  const { results } = await env.DB.prepare(
    `SELECT b.*, e.nombre, ${distintivos},
       (SELECT json_group_array(json_array(f.titulo, f.url) ORDER BY f.orden)
        FROM fuentes f WHERE f.empresa = b.empresa AND f.fecha = b.fecha) fuentes
     FROM json_each(?) caso
       JOIN brechas b ON b.empresa = caso.value ->> 0 AND b.fecha = caso.value ->> 1
       JOIN empresas e ON e.id = b.empresa
     ORDER BY caso.key`,
  )
    .bind(JSON.stringify(casos.map((b) => [b.empresa, b.fecha])))
    .all<Omit<Brecha, 'fuentes'> & { fuentes: string }>()
  return results.map((b): Brecha => ({ ...b, fuentes: JSON.parse(b.fuentes) }))
}

export async function historial(id: string) {
  const [empresa, casos, sector] = await env.DB.batch<any>([
    env.DB.prepare(`SELECT e.nombre, e.sector, ${distintivos} FROM empresas e WHERE e.id = ?`).bind(id),
    env.DB.prepare(
      'SELECT empresa, fecha, riesgo, titulo, resumen, respuesta, revision, revisar FROM brechas WHERE empresa = ? ORDER BY fecha DESC',
    ).bind(id),
    // Los casos del mismo sector, del más cercano en el tiempo al más lejano.
    env.DB.prepare(
      `SELECT b.empresa, e.nombre, b.fecha, b.riesgo, b.resumen FROM ${tablas}
       WHERE e.sector = (SELECT sector FROM empresas WHERE id = ?1)
       ORDER BY abs(julianday(b.fecha) - (SELECT julianday(max(fecha)) FROM brechas WHERE empresa = ?1)), b.empresa`,
    ).bind(id),
  ])
  if (!empresa.results.length) return null
  return {
    ...(empresa.results[0] as Distintivos & { nombre: string; sector: string }),
    casos: casos.results as Pick<
      Brecha,
      'empresa' | 'fecha' | 'riesgo' | 'titulo' | 'resumen' | 'respuesta' | 'revision' | 'revisar'
    >[],
    casosSector: sector.results as Pick<
      Resumen,
      'empresa' | 'nombre' | 'fecha' | 'riesgo' | 'resumen'
    >[],
  }
}

export async function indice() {
  const { results } = await env.DB.prepare(
    'SELECT empresa, fecha, riesgo, revision FROM brechas ORDER BY fecha DESC, empresa',
  ).all<Pick<Brecha, 'empresa' | 'fecha' | 'riesgo' | 'revision'>>()
  return results
}
