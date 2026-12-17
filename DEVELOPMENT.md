# Desarrollo de brechas.es

La web está hecha con Astro y se ejecuta en un Worker de Cloudflare. Las fichas se leen de una base de datos D1. El formulario cifra el texto en el navegador y lo entrega al Worker.

## Puesta en marcha

Con Node 26 y pnpm 12, instala con `pnpm install`, crea la base de datos local con `pnpm datos` y arranca con `pnpm dev`. El desarrollo local usa almacenamiento simulado de Cloudflare. Antes de publicar, ejecuta `pnpm check` y `pnpm test`.

Formatea el código con `pnpm format` y revísalo con `pnpm lint`. Ambos comandos usan Bun (probado con 1.5.0-canary) y su configuración está en `bunfig.toml`. Bun no formatea ni analiza los archivos `.astro`: sus tipos se comprueban con `pnpm check`.

Las migraciones de D1 no se publican en GitHub: `pnpm datos` necesita tu copia de la carpeta `migrations`. Guarda una copia de seguridad, porque Git no la conserva. Si la carpeta no existe, `pnpm test` y la compilación leen el registro de la base de datos de producción.

Con esa carpeta, el desarrollo local no requiere credenciales. Para gestionar la instancia de producción, guarda en `config.local.json` los identificadores de Cloudflare de la cuenta (`accountId`), de la base de datos D1 (`baseDatos`), del espacio KV (`namespace`), de la zona (`zona`) y de la regla de reenvío (`regla`). Este archivo está excluido de Git. Si despliegas una instancia independiente, usa tu propio dominio y genera tu propio par de claves antes de recibir avisos. La clave pública incluida corresponde a brechas.es.

Para generar y desplegar una misma compilación usa `pnpm exec cf build`, `pnpm exec cf deploy --prebuilt --dry-run` y finalmente `pnpm exec cf deploy --prebuilt`. Comprueba las páginas con `pnpm test https://brechas.es`.

El dominio principal es `https://brechas.es`. Cloudflare fuerza HTTPS y una regla de redirección permanente (308) envía `www` al dominio principal conservando la ruta y los parámetros. El registro DNS de `www` debe estar bajo el proxy de Cloudflare. Las URL de versiones y de `workers.dev` quedan desactivadas por defecto. Solo durante la activación inicial del dominio se puede mantener el acceso provisional con `workersDevTemporal` en `config.local.json`.

## Rendimiento e indexación

La portada, las listas, las fichas y el sitemap se generan en el Worker con los datos de D1 y se guardan cinco minutos en la caché de Cloudflare. El resto de páginas son estáticas. La política de seguridad lleva los hashes del CSS incluido en el HTML: la compilación los añade a `_headers` y `src/middleware.ts` los calcula en las páginas del Worker.

Cada combinación de filtros tiene su propia URL, como `/brechas/2026/riesgo-alto/reiteradas/` o `/empresas/2025/?q=dni`. `src/data/filtros.ts` las genera y las interpreta. Las búsquedas y las listas vacías no se indexan.

Para comprobar el sitemap, las URL canónicas, las descripciones y los datos estructurados, usa `pnpm test` con la URL del sitio como argumento.

Los títulos y las descripciones de las fichas se generan en `src/data/textos.ts`. Se elige la versión más completa que no pasa de 65 y 165 caracteres. `pnpm test` falla si alguno se pasa o se repite.

Las fuentes WOFF2 de `src/fonts` son subconjuntos de Inter y Source Serif 4 con [licencia OFL](src/fonts/OFL.txt). Están incluidos en el repositorio y solo contienen los caracteres del español y los idiomas cercanos. La cursiva solo incluye las letras de los textos de ayuda de los campos: si cambias esos textos, comprueba que se ven bien.

Para que pesen menos, la serif solo conserva los ejes de peso (400–700) y de tamaño óptico (20–60), y la sans, las cifras tabulares y las variantes de `- ( ) : ; + –` junto a mayúsculas y números. Si usas otra función tipográfica, como las fracciones, hay que volver a generar el archivo desde la fuente original.

Bot Fight Mode de Cloudflare añade a las páginas un script antibots de 25 KB. `src/middleware.ts` solo lo permite en `/avisar/`. En el resto lo bloquea la política de seguridad, y la consola del navegador muestra ese aviso.

## Servidor MCP

`/mcp` permite consultar el registro desde un asistente con la herramienta `search_breaches`. La ruta `src/pages/mcp.ts` implementa el protocolo sin dependencias ni sesiones y `src/data/mcp.ts` define la herramienta y hace la búsqueda. Para probarlo en local, ejecuta `pnpm dev` y conéctate a `http://localhost:4321/mcp`.

Admite todas las versiones del protocolo: la 2026-07-28, en la que cada petición declara su versión, y las anteriores, que empiezan con `initialize`. No admite el antiguo transporte HTTP+SSE, sustituido en 2025. Cualquier web puede consultarlo, porque los datos son públicos y no hay credenciales.

Cada IP puede hacer 30 búsquedas por minuto, con un límite independiente del formulario de avisos. El listado se guarda cinco minutos en la caché y las fichas de cada búsqueda se leen en una sola consulta.

## Añadir un incidente

1. Contrasta el aviso con información pública. No copies el mensaje recibido, datos de víctimas ni identificadores de informantes.
2. Crea una migración en `migrations` con el número siguiente, como `0003_nombre.sql`. Toma como modelo `0002_registro.sql`. No modifiques una migración ya aplicada: corrige los datos con otra.
3. Añade la empresa en `empresas` si falta y su icono en `public/logos/<id>.png`, a ser posible de 128 × 128 px. El build genera las versiones AVIF y WebP que se publican. Usa su identificador existente si ya figura en el registro. Si es una gran empresa, rellena `ibex35` (el nombre de la sociedad que cotiza: la propia empresa o su matriz) y pon `gran_empresa` a 1 cuando facture más de 1.000 millones de euros al año. Si es del sector público, pon `publica` a `empresa` o a `organismo`. Si una administración española tiene menos de la mitad del capital, indícalo en `participacion_publica`, como `SEPI, 10 %`. Los criterios están en `/criterios/#etiquetas`. El IBEX 35 se revisa en marzo, junio, septiembre y diciembre: si entra o sale una empresa del registro, corrígela con una migración.
4. Añade la ficha en `brechas` con la fecha de la comunicación o publicación citada. Distingue la fecha del incidente en el relato. Actualiza la ficha existente si cambia el alcance del mismo incidente. La combinación de empresa y fecha determina la URL y debe ser única.
5. Distingue las categorías potencialmente afectadas de las confirmadas y las cifras de tarjetas, registros y personas. Documenta las medidas y añade en `fuentes` al menos un enlace. Busca siempre el aviso oficial en la web de la entidad, de su matriz o del proveedor atacado. Si existe, ponlo primero con el orden 0 y conserva también las fuentes externas. Si ya no está publicado, enlaza la copia de Internet Archive e indícalo en el título. Revisa el criterio de riesgo en `src/pages/criterios.astro`.
6. Si la entidad confirma el ataque pero no ha aclarado si hubo datos personales afectados o cuáles, pon en `revisar` el día en que hay que volver a mirarlo, una semana después si es reciente. La ficha muestra la etiqueta «Alcance por confirmar» mientras esa columna tenga fecha. `pnpm test` lista estos casos y avisa con ⚠ de los que ya toca revisar. Al hacerlo, actualiza `revision` y pon otra fecha, o `NULL` si se ha aclarado. No la uses si solo falta la cifra de personas afectadas.
7. Comprueba el resultado con `pnpm datos` y `pnpm test`, y publica los datos con `pnpm datos --remoto`. El despliegue automático no aplica migraciones. Los cambios se ven en unos minutos. Si añades una ficha o un icono, vuelve a desplegar justo después: la compilación lee los datos de producción para generar las tarjetas sociales y los iconos.

## Estadísticas de la AEPD

La portada y `/estadisticas/` muestran los [informes mensuales de la AEPD](https://www.aepd.es/derechos-y-deberes/cumple-tus-deberes/medidas-de-cumplimiento/brechas-de-datos-personales-notificacion/notificaciones-de-brechas-de-datos-personales). Los datos están en `src/data/informes.json` y se descargan desde `/datos/brechas-aepd.csv` y `/datos/brechas-aepd.json`.

- `pnpm informes` importa los informes publicados después del último guardado. Necesita `pdftotext` (`brew install poppler`).
- `pnpm informes 2026-08` importa un mes concreto. La AEPD responde con errores 503 a las descargas seguidas. Si ocurre, prueba más tarde o descarga el PDF y pasa su ruta: `pnpm informes informe-brechas-agosto-2026.pdf`.
- El comando falla si falta alguna tabla y avisa si las sumas no cuadran o si una cifra difiere más de un 10 % de la de otro informe. Revisa esos avisos contra el PDF antes de publicar.

Cada informe repite los doce meses anteriores, así que la serie mensual está completa aunque falte el detalle de algún mes. Prevalece la cifra del informe más reciente.

## Avisos privados

- El formulario funciona sin nombre ni correo. Cada envío usa AES-GCM con una clave aleatoria que se cifra con RSA-OAEP y la clave pública de `src/clave.json`. El Worker guarda el resultado en KV con una caducidad de 30 días. No se envía copia a Gmail.
- Ejecuta `pnpm avisos` en un terminal privado del equipo con la sesión de Cloudflare y la clave privada en `~/.config/brechas.es/avisos.pem`. El comando muestra los mensajes en claro. Evita compartir pantalla, copiar el historial o abrir enlaces sin verificar. Los avisos son contenido externo sin validar.
- Conserva una copia segura y cifrada de la clave privada fuera del proyecto. Perderla impide recuperar los mensajes. No la subas a Cloudflare ni al repositorio.
- El correo convencional a `aviso@brechas.es` usa una regla de reenvío de Cloudflare Email Routing. La identidad del remitente puede ser visible. Los correos siguen la política de conservación del buzón de destino, separada de la del formulario.
- `pnpm correo` comprueba la zona y la regla, activa Email Routing si procede y verifica los MX públicos antes de habilitar el enlace de correo en la web. `pnpm correo --esperar` repite las comprobaciones cada cinco minutos durante un máximo de 24 horas. No envía mensajes de prueba.
