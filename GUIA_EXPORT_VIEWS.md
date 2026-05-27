# Guia de `export-views`

## Guia de usuario

`export-views` es el comando del proyecto para exportar vistas Angular como HTML estatico real usando prerender/SSG.

La salida final se genera en la carpeta:

```txt
HTML/
```

Actualmente se exportan solo archivos `.html`. Por defecto, el CLI limpia metadatos de Angular para dejar un HTML estatico mas plano.

### Comando principal

Desde la raiz del proyecto:

```bash
export-views
```

Ese comando:

1. Lee `NAUF/export-html.config.json`.
2. Expande las rutas parametrizadas.
3. Escribe `NAUF/export-html-routes.txt`.
4. Ejecuta el build/prerender de Angular.
5. Copia los HTML generados a `HTML/`.

Ejemplo de salida esperada:

```txt
HTML/index.html
HTML/usuarios_42_index.html
HTML/usuarios_128_index.html
HTML/usuarios_204_index.html
```

La ruta `/` se mantiene como `HTML/index.html`. El resto de rutas se guardan como archivos planos: los segmentos de la URL se unen con `_` y se agrega el sufijo `_index.html`.

### Ver las rutas que se van a exportar

```bash
export-views routes
```

Este comando no ejecuta build. Solo muestra la lista final de rutas expandida desde `NAUF/export-html.config.json`.

Ejemplo:

```txt
/
/usuarios/128
/usuarios/204
/usuarios/42
```

### Escribir el archivo de rutas para Angular

```bash
export-views routes --write
```

Esto genera:

```txt
NAUF/export-html-routes.txt
```

Ese archivo es el que Angular usa como `routesFile` para prerenderizar.

### Regenerar la configuracion de rutas

```bash
export-views init --force
```

Este comando vuelve a descubrir rutas desde el proyecto y regenera:

```txt
NAUF/export-html.config.json
```

Si la terminal es interactiva, permite decidir que rutas incluir y que valores usar para parametros.

Para regenerar sin preguntas, usando valores inferidos:

```bash
export-views init --force --yes
```

### Cambiar valores de rutas parametrizadas

Edita directamente `NAUF/export-html.config.json`.

Ejemplo:

```json
{
  "$schema": "./export-html.schema.json",
  "outputDir": "HTML",
  "cleanHtml": true,
  "routes": [
    "/"
  ],
  "parameterizedRoutes": [
    {
      "route": "/usuarios/:id",
      "params": {
        "id": [
          "42",
          "128",
          "204"
        ]
      }
    }
  ]
}
```

Para exportar otro usuario, agrega su valor:

```json
"id": [
  "42",
  "128",
  "204",
  "999"
]
```

Despues ejecuta:

```bash
export-views
```

### Desactivar la limpieza HTML

La limpieza se controla desde `NAUF/export-html.config.json`:

```json
"cleanHtml": true
```

Si necesitas comparar contra el HTML crudo generado por Angular:

```json
"cleanHtml": false
```

### Usar el comando con npm

Tambien se puede ejecutar desde npm:

```bash
npm run export:views
```

Y para regenerar configuracion:

```bash
npm run export:views:init
```

### Hacer disponible el CLI global

Desde la raiz del proyecto:

```bash
npm link
```

Luego se puede ejecutar:

```bash
export-views
```

En Windows PowerShell, si vuelve a aparecer un bloqueo de politicas con `export-views.ps1`, se puede usar:

```bash
export-views.cmd
```

## Guia tecnica

### Archivos principales

El CLI esta implementado en:

```txt
bin/export-views.mjs
```

La configuracion de rutas vive en:

```txt
NAUF/export-html.config.json
```

El esquema del JSON vive en:

```txt
NAUF/export-html.schema.json
```

El archivo temporal que Angular consume para prerenderizar vive en:

```txt
NAUF/export-html-routes.txt
```

La limpieza del HTML final se ejecuta durante la copia a `HTML/`.

La configuracion Angular de prerender esta en:

```txt
angular.json
```

Las entradas SSR/SSG son:

```txt
NAUF/main.server.ts
NAUF/app.config.server.ts
```

### Comandos internos

El binario soporta estos comandos:

```bash
export-views init
export-views routes
export-views build
export-views help
```

Si se ejecuta sin subcomando:

```bash
export-views
```

equivale a:

```bash
export-views build
```

### Flujo de `export-views init`

`init` descubre rutas, asegura la configuracion Angular necesaria y genera `NAUF/export-html.config.json`.

Paso a paso:

1. Lee `angular.json`.
2. Selecciona el proyecto Angular principal.
3. Lee `sourceRoot`, normalmente `src`.
4. Busca el primer archivo que termine en `.routes.ts`.
5. En este proyecto encuentra `src/app/app.routes.ts`.
6. Extrae valores `path:` del archivo de rutas.
7. Convierte `path: ''` en `/`.
8. Convierte `path: 'usuarios/:id'` en `/usuarios/:id`.
9. Ignora rutas `**`.
10. Ignora rutas que tengan `redirectTo`.
11. Detecta parametros por segmentos con `:`, por ejemplo `:id`.
12. Escanea archivos `.ts` y `.html` dentro de `src`.
13. Excluye archivos `.spec.ts`.
14. Intenta inferir valores de parametros desde patrones conocidos.

Para `/usuarios/:id`, el parametro detectado es:

```txt
id
```

Los valores se infieren buscando cosas como:

```ts
id: '42'
```

o enlaces Angular como:

```html
<a [routerLink]="['/usuarios', '42']">
```

Con eso genera:

```json
{
  "route": "/usuarios/:id",
  "params": {
    "id": [
      "42",
      "128",
      "204"
    ]
  }
}
```

Importante: la inferencia es una ayuda inicial. La fuente final de verdad es siempre `NAUF/export-html.config.json`.

### Flujo de `export-views routes`

`routes` no descubre rutas nuevas.

Paso a paso:

1. Lee `NAUF/export-html.config.json`.
2. Toma las rutas simples de `routes`.
3. Toma las rutas parametrizadas de `parameterizedRoutes`.
4. Reemplaza cada parametro por sus valores configurados.
5. Ordena y muestra la lista final.

Ejemplo:

```json
{
  "route": "/usuarios/:id",
  "params": {
    "id": [
      "42",
      "128"
    ]
  }
}
```

Se expande a:

```txt
/usuarios/42
/usuarios/128
```

Si una ruta tuviera mas de un parametro, el CLI genera combinaciones cartesianas.

Ejemplo conceptual:

```json
{
  "route": "/tiendas/:storeId/productos/:productId",
  "params": {
    "storeId": [
      "madrid",
      "valencia"
    ],
    "productId": [
      "10",
      "20"
    ]
  }
}
```

Resultado:

```txt
/tiendas/madrid/productos/10
/tiendas/madrid/productos/20
/tiendas/valencia/productos/10
/tiendas/valencia/productos/20
```

### Flujo de `export-views build`

`build` es el flujo completo.

Paso a paso:

1. Lee `NAUF/export-html.config.json`.
2. Expande todas las rutas.
3. Escribe `NAUF/export-html-routes.txt`.
4. Ejecuta Angular CLI local con Node:

```bash
node ./node_modules/@angular/cli/bin/ng.js build prerenderizado --configuration production
```

5. Angular usa `angular.json`.
6. `angular.json` tiene configurado:

```json
"server": "NAUF/main.server.ts",
"prerender": {
  "routesFile": "NAUF/export-html-routes.txt",
  "discoverRoutes": false
}
```

7. Angular prerenderiza las rutas indicadas.
8. Angular deja el resultado en `dist/prerenderizado/browser`.
9. El CLI borra y recrea `HTML/`.
10. Lee cada `index.html` prerenderizado.
11. Si `cleanHtml` no es `false`, limpia artefactos de Angular.
12. Escribe solo los HTML finales en `HTML/` usando nombres planos.

Ejemplo de mapeo:

```txt
/                         -> HTML/index.html
/usuarios/42              -> HTML/usuarios_42_index.html
/usuarios/128             -> HTML/usuarios_128_index.html
/tiendas/madrid/productos/10 -> HTML/tiendas_madrid_productos_10_index.html
```

### Por que existe SSR/SSG

Angular necesita una entrada server para renderizar HTML real en build time.

Por eso se agregaron:

```txt
NAUF/main.server.ts
NAUF/app.config.server.ts
```

`NAUF/main.server.ts` exporta el bootstrap server:

```ts
const bootstrap = (context: BootstrapContext) => bootstrapApplication(AppComponent, config, context);

export default bootstrap;
```

El `BootstrapContext` es necesario para que Angular renderice con la plataforma server correcta durante el prerender.

### Reglas actuales del exportador

El exportador:

1. Exporta solo rutas validas configuradas.
2. Ignora `**`.
3. Ignora redirects.
4. No intenta adivinar parametros durante `routes` ni durante `build`.
5. Usa `NAUF/export-html.config.json` como fuente final.
6. Copia solo archivos `.html` a `HTML/`.
7. Limpia metadatos Angular si `cleanHtml` esta activo.
8. Guarda las rutas exportadas como archivos planos, no como subdirectorios.

### Limpieza HTML

La limpieza se hace con `parse5`, no con reemplazos directos sobre strings.

Actualmente elimina:

1. Comentarios de anclaje generados por Angular, como `<!---->`.
2. Atributos de encapsulacion, como `_ngcontent-*` y `_nghost-*`.
3. Metadatos SSR/hidratacion, como `ng-version`, `ng-server-context`, `ngh` y `ng-reflect-*`.
4. Atributos de directivas Angular que quedan serializados, como `routerlink` y `routerlinkactive`.
5. Etiquetas wrapper de componentes Angular con prefijo `app-`, conservando su contenido interno.
6. Etiquetas `router-outlet`.
7. Scripts del bundle Angular, como `main-*.js`, `polyfills-*.js`, `runtime-*.js`, `scripts-*.js` y `chunk-*.js`.
8. Precargas de modulos JS generadas para esos bundles.
9. Enlaces a hojas de estilo generadas por Angular, como `styles-*.css`, porque la carpeta `HTML/` contiene solo HTML.

### Limitaciones actuales

La deteccion automatica de parametros es heuristica. Sirve para generar una primera configuracion, pero no reemplaza una fuente de datos real.

Casos que conviene configurar manualmente:

1. Parametros que vienen de una API.
2. Parametros que vienen de una base de datos.
3. Rutas lazy complejas.
4. Rutas generadas dinamicamente.
5. Slugs que no aparecen escritos en `.ts` o `.html`.

En esos casos, edita `NAUF/export-html.config.json` directamente o genera ese JSON desde otra fuente antes de ejecutar `export-views`.
