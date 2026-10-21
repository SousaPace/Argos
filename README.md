# IRL Tracking

Mapa de planta "en vivo": muestra dónde está cada carga, la ruta que debe seguir y su siguiente
paso, dibujados sobre el render real de la planta.

Proyecto **separado de Atlas**. Lee la base de datos de Atlas en **solo lectura** (nunca escribe)
y no comparte código con Atlas. Las reglas que replica (estado visual de la carga, código con
revisión) están en `src/atlas/status.ts` y deben seguir a Atlas si cambian allá.

## Qué muestra

- **Estado de máquinas en vivo**: las máquinas con nombre real (hoy la fila de arriba: DCM 1, 3, 4,
  8, 9, 11, 12) se pintan con el color de su estado y muestran su modo, leídos de la pantalla de
  máquinas DCM (`SYMPHONY_URL`, solo lectura: la misma llamada que hace esa pantalla). Colores y
  etiquetas copiados de esa pantalla: OK azul, Process amarillo, Fault rojo, Down naranja, Die setup
  morado, Offline negro. Los nombres por posición están en `src/plant-map/machine-names.ts` (ojo: el
  serial no siempre es el nombre, p. ej. DCM 3 = `DA6009`).
- **Cargas (ATLAS, solo lectura)**: en piso, HOLD/bloqueadas, pre-almacén y almacén, en el panel.
- **Planta**: personal (311), montacargas (5, simulado), máquinas, cuarentenas y almacenes.
- **Simulación decorativa**: montacargas que hacen viajes (fusión → máquinas → almacén), personas
  caminando y trabajando, y conteo de cajas en cuarentena/almacén. Marcado como simulado; no lee ni
  escribe nada.

La pantalla cabe completa sin scroll y se actualiza sola cada 15 s.

### Límites conocidos

- Solo las máquinas nombradas tienen estado; el resto se irá nombrando por posición.
- Las cargas aún no se dibujan en el plano: falta saber qué máquina física corre cada proceso.
- **Sin login**: la app no tiene autenticación. No exponerla fuera de la red de planta.

## Desarrollo

```bash
pnpm install
cp .env.example .env   # ATLAS_DATABASE_URL apuntando a la base de Atlas
pnpm dev               # http://localhost:3100
pnpm test && pnpm typecheck && pnpm lint
```

> **WSL con el repo en `/mnt/c`:** los cambios de archivos no generan eventos y `pnpm dev` no
> recarga solo: hay que reiniciarlo (o clonar el repo dentro de Linux, en `~/`). Igual que Atlas.

| Variable             | Descripción                                                              |
| -------------------- | ------------------------------------------------------------------------ |
| `ATLAS_DATABASE_URL` | PostgreSQL de Atlas. Usar un rol con solo `SELECT`; la app además abre cada conexión en modo solo lectura |
| `PLANT_TIME_ZONE`    | Opcional. Zona horaria de planta (default `America/Mexico_City`)          |
| `SYMPHONY_URL`       | Opcional. Pantalla de máquinas DCM (p. ej. `http://10.101.108.71:8080/`), solo lectura. Sin ella el mapa muestra las máquinas sin estado |

## El plano

`public/plant/layout.webp` es el render de la planta (1413 × 1113, vista superior recta, sin perspectiva). `src/plant-map/layout.ts` tiene,
en pixeles de esa imagen, las 36 máquinas (`M01`…`M36`, izquierda→derecha, arriba→abajo) y los
pasillos. Las rutas se dibujan solo por pasillos (`src/plant-map/aisle-path.ts`, Dijkstra sobre el
grafo de pasillos). Si el render cambia, hay que volver a medir esas coordenadas.
