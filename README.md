[![Portada de brechas.es con las últimas brechas del registro y la gráfica de notificaciones mensuales](.github/portada.png)](https://brechas.es)

# brechas.es

Registro público de brechas de seguridad y exposición de datos personales en España. Cada ficha recoge la empresa, la fecha, los datos afectados, el nivel de riesgo y las fuentes públicas del caso.

[Web](https://brechas.es) · [Manifiesto](https://brechas.es/manifiesto/) · [Avisar en privado](https://brechas.es/avisar/)

## Qué incluye

- **Registro:** brechas y empresas con buscador y filtros por año y riesgo. Los [criterios](https://brechas.es/criterios/) explican cómo se verifican los casos.
- **Estadísticas:** los informes mensuales de la Agencia Española de Protección de Datos (AEPD), con descarga en CSV y JSON.
- **Avisos privados:** un formulario que cifra el mensaje en el navegador y funciona sin nombre ni correo.

## MCP

La herramienta `search_breaches` permite consultar el registro público de brechas.es. Busca por empresa u organismo, fecha del aviso, nivel de riesgo o datos afectados y devuelve las fichas con sus fuentes.

### Codex

```bash
codex mcp add brechas-es --url https://brechas.es/mcp
```

### Claude Code

```bash
claude mcp add --transport http brechas-es https://brechas.es/mcp
```

## Colaborar

Puedes abrir una propuesta de cambio con una corrección, una mejora o un incidente **ya público**. Incluye la fuente. Las incidencias y las propuestas de cambio de GitHub son públicas. Para información confidencial consulta [SECURITY.md](.github/SECURITY.md).

Para instalar el proyecto, añadir un incidente o actualizar las estadísticas, sigue [DEVELOPMENT.md](DEVELOPMENT.md).

### Desarrollar el MCP

Ejecuta `pnpm install` en la raíz del proyecto. `pnpm test:mcp` prueba ambos transportes con datos de prueba y `pnpm check` comprueba los tipos.

- **Local por `stdio`.** `pnpm mcp` inicia el servidor y consulta el registro público de brechas.es.
- **Local por HTTP.** Inicializa D1 con `pnpm datos` y ejecuta `pnpm dev` para probar `http://localhost:4321/mcp`. Este modo requiere las migraciones locales. [Preparar D1](DEVELOPMENT.md#puesta-en-marcha)

La herramienta se registra en `mcp/server.ts` y la ruta HTTP se define en `src/pages/mcp.ts`.

## Licencia

El código se distribuye bajo la [licencia MIT](LICENSE). Los nombres y logotipos de las empresas pertenecen a sus titulares y se utilizan para identificar las fichas del registro.

Estos iconos proceden de Wikimedia Commons, están redimensionados y conservan su licencia:

- [Guardia Civil](https://commons.wikimedia.org/wiki/File:Emblem_of_the_Spanish_Civil_Guard.svg), de Heralder, [CC BY-SA 3.0](https://creativecommons.org/licenses/by-sa/3.0/)
- [Paracuellos de Jarama](https://commons.wikimedia.org/wiki/File:Escudo_de_Paracuellos_del_Jarama.svg), de SanchoPanzaXXI, [CC BY-SA 3.0](https://creativecommons.org/licenses/by-sa/3.0/)
- [CNMC](https://commons.wikimedia.org/wiki/File:CNMC_logo_2.png), de CNMC, [CC BY-SA 3.0](https://creativecommons.org/licenses/by-sa/3.0/)
- [Junta de Andalucía](https://commons.wikimedia.org/wiki/File:Emblema_de_la_Junta_de_Andaluc%C3%ADa_2020.svg), de Basque mapping, [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/)
- [Melilla](https://commons.wikimedia.org/wiki/File:Escudo_de_Melilla_%28Espa%C3%B1a%29.svg), de Erlenmeyer, [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/)
- [Formentera](https://commons.wikimedia.org/wiki/File:Escudo_de_Formentera_%28Islas_Baleares%29.svg), de Erlenmeyer, [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/)
- [Castilla-La Mancha](https://commons.wikimedia.org/wiki/File:Escudo_de_Castilla-La_Mancha.svg), de Valadrem y Miguillen, [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/)
- [Cantabria](https://commons.wikimedia.org/wiki/File:Emblema_del_Gobierno_de_Cantabria.svg), de Rafael San Emeterio y Andreuvv, [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/)
- [Generalitat de Catalunya](https://commons.wikimedia.org/wiki/File:Senyal_de_la_Generalitat_de_Catalunya_bicolor.svg), de Generalitat de Catalunya, [CC BY-SA 2.5](https://creativecommons.org/licenses/by-sa/2.5/)
