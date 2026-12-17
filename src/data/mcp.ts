import { waitUntil } from 'cloudflare:workers'
import { fichas, filtrar, normalizar } from './consultas'
import { slug, type Resumen, type Riesgo } from './registro'

const niveles = { low: 'Bajo', medium: 'Medio', high: 'Alto', very_high: 'Muy alto' } as const
type Nivel = keyof typeof niveles
const nombres = Object.keys(niveles) as Nivel[]
const nivel = (riesgo: Riesgo) => nombres.find((nombre) => niveles[nombre] === riesgo)!

const texto = { type: 'string' }
const dia = { type: 'string', format: 'date' }
const busqueda = { type: 'string', minLength: 1, maxLength: 100 }
const objeto = <T extends Record<string, object>>(
  properties: T,
  required = Object.keys(properties),
) => ({
  type: 'object',
  properties,
  required,
  additionalProperties: false,
})

export const herramienta = {
  name: 'search_breaches',
  title: 'Search public breach notices',
  description:
    'Search the public brechas.es register of documented data breaches affecting people in Spain. Combine optional filters and get the full notices with their public sources, newest notice first. Notice text and source titles are in their original language. The register covers a selection of publicly documented incidents.',
  inputSchema: objeto(
    {
      company: { ...busqueda, description: 'Part of a company or organisation name.' },
      dateFrom: { ...dia, description: 'Earliest notice or publication date, inclusive (YYYY-MM-DD).' },
      dateTo: { ...dia, description: 'Latest notice or publication date, inclusive (YYYY-MM-DD).' },
      risk: {
        type: 'string',
        enum: nombres,
        description: 'Editorial risk level estimated by brechas.es.',
      },
      affectedData: {
        ...busqueda,
        description:
          'Text in the published description of affected data. Use Spanish terms such as DNI, IBAN or historia clínica.',
      },
      limit: {
        type: 'integer',
        minimum: 1,
        maximum: 20,
        default: 5,
        description: 'Maximum number of full notices to return.',
      },
      offset: {
        type: 'integer',
        minimum: 0,
        default: 0,
        description: 'Number of matching notices to skip. Use nextOffset from the previous result.',
      },
    },
    [],
  ),
  outputSchema: objeto({
    notices: {
      type: 'array',
      items: objeto({
        url: texto,
        company: texto,
        notifiedOn: { ...dia, description: 'Date of the documented notice or publication.' },
        risk: { type: 'string', enum: nombres },
        dataSummary: texto,
        title: texto,
        scopePending: {
          type: 'boolean',
          description: 'The register marks the scope of the data exposure as pending confirmation.',
        },
        whatHappened: texto,
        affectedData: texto,
        response: texto,
        advice: texto,
        sources: { type: 'array', items: objeto({ title: texto, url: texto }) },
      }),
    },
    nextOffset: { type: ['integer', 'null'] },
  }),
  annotations: { readOnlyHint: true, openWorldHint: true },
}

/** Argumentos que no cumplen el esquema. El mensaje se devuelve al cliente. */
export class ArgumentoInvalido extends Error {}

function leer(argumentos: Record<string, unknown>) {
  const exigir = (valido: boolean, mensaje: string) => {
    if (!valido) throw new ArgumentoInvalido(mensaje)
  }
  for (const nombre of Object.keys(argumentos))
    exigir(Object.hasOwn(herramienta.inputSchema.properties, nombre), `Unknown argument: ${nombre}.`)

  const buscado = (nombre: string) => {
    const valor = argumentos[nombre]
    if (valor === undefined) return ''
    const limpio = typeof valor === 'string' && valor.length <= 100 ? normalizar(valor) : ''
    exigir(limpio !== '', `${nombre} must be search text of 1 to 100 characters.`)
    return limpio
  }
  const fecha = (nombre: string) => {
    const valor = argumentos[nombre]
    if (valor === undefined) return undefined
    const iso = typeof valor === 'string' && /^\d{4}-\d\d-\d\d$/.test(valor) ? valor : ''
    const real = new Date(iso)
    // Date acepta días como el 30 de febrero y los pasa al mes siguiente.
    exigir(
      !Number.isNaN(real.getTime()) && real.toISOString().startsWith(iso),
      `${nombre} must be a valid date (YYYY-MM-DD).`,
    )
    return iso
  }
  const entero = (nombre: string, defecto: number, minimo: number, maximo: number) => {
    const valor = argumentos[nombre] ?? defecto
    exigir(
      Number.isSafeInteger(valor) && (valor as number) >= minimo && (valor as number) <= maximo,
      `${nombre} must be an integer from ${minimo} to ${maximo}.`,
    )
    return valor as number
  }

  const { risk } = argumentos
  exigir(
    risk === undefined || nombres.includes(risk as Nivel),
    `risk must be one of: ${nombres.join(', ')}.`,
  )
  const filtros = {
    empresa: buscado('company'),
    datos: buscado('affectedData'),
    desde: fecha('dateFrom'),
    hasta: fecha('dateTo'),
    riesgo: risk === undefined ? undefined : niveles[risk as Nivel],
    limite: entero('limit', 5, 1, 20),
    salto: entero('offset', 0, 0, 100_000),
  }
  const { desde, hasta } = filtros
  exigir(!desde || !hasta || desde <= hasta, 'dateFrom must be on or before dateTo.')
  return filtros
}

/** El listado sirve para todas las búsquedas, así que se guarda cinco minutos como las páginas. */
async function listado(site: URL): Promise<Resumen[]> {
  const cache = (caches as unknown as { default: Cache }).default
  const clave = new URL('/mcp?listado=' + import.meta.env.BRECHAS_BUILD, site)
  const guardado = await cache.match(clave)
  if (guardado) return guardado.json()
  const brechas = await filtrar({})
  const copia = Response.json(brechas, { headers: { 'Cache-Control': 'public, s-maxage=300' } })
  waitUntil(cache.put(clave, copia))
  return brechas
}

export async function buscar(argumentos: Record<string, unknown>, site: URL) {
  const { empresa, datos, desde, hasta, riesgo, limite, salto } = leer(argumentos)
  const casos = (await listado(site)).filter(
    (b) =>
      (!riesgo || b.riesgo === riesgo) &&
      (!desde || b.fecha >= desde) &&
      (!hasta || b.fecha <= hasta) &&
      normalizar(b.nombre).includes(empresa) &&
      (normalizar(b.resumen).includes(datos) || normalizar(b.datos).includes(datos)),
  )
  const fin = salto + limite
  const pagina = await fichas(casos.slice(salto, fin))
  return {
    notices: pagina.map((b) => ({
      url: new URL(`/brecha/${slug(b)}/`, site).href,
      company: b.nombre,
      notifiedOn: b.fecha,
      risk: nivel(b.riesgo),
      dataSummary: b.resumen,
      title: b.titulo,
      scopePending: b.revisar !== null,
      whatHappened: b.hechos,
      affectedData: b.datos,
      response: b.respuesta,
      advice: b.consejo,
      sources: b.fuentes.map(([title, url]) => ({ title, url })),
    })),
    nextOffset: fin < casos.length ? fin : null,
  }
}
