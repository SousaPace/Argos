# IRL Tracking

Mapa de planta "en vivo": muestra dónde está cada carga, la ruta que debe seguir y su siguiente
paso, dibujados sobre el render real de la planta.

Proyecto **separado de Atlas**. Lee la base de datos de Atlas en **solo lectura** (nunca escribe)
y no comparte código con Atlas. Las reglas que replica (estado visual de la carga, código con
revisión) están en `src/atlas/status.ts` y deben seguir a Atlas si cambian allá.

## Qué muestra (fase 1)

- **Cargas por máquina**: cada máquina con cargas muestra cuántas hay; el color indica el estado
  más urgente (HOLD/bloqueada → retrabajo → espera de montacargas → OK) y un cuadro **H** marca HOLD.
- **Movimientos pendientes**: flechas animadas por los pasillos desde la máquina actual hasta la
  del siguiente proceso, para cada carga que terminó su paso y espera montacargas.
- **Ruta de una carga**: tocar una máquina lista sus cargas; tocar una carga dibuja su ruta completa
  (hecho, actual, siguiente, pendiente).
- **Fuera del mapa**: pre-almacén y almacén se muestran como contadores (no tienen zona en el render).

La pantalla cabe completa sin scroll y se actualiza sola cada 30 s.

### Límites conocidos

- **Posición = último escaneo** en Atlas (sello CC / movimiento de montacargas). Entre escaneos no
  hay rastreo.
- **Máquina provisional**: Atlas no sabe qué máquina física corre cada proceso. En fase 1 cada
  proceso recibe una máquina del mapa automáticamente (`src/plant-map/placement.ts`). La pantalla lo
  advierte. Fase 2: tabla configurada proceso → máquina(s) reales.
- **Cuarentena (Q) y zonas de acumulación** están en el render pero no tienen datos: Atlas no
  registra que una carga entre ahí. Pendiente de decidir si una carga en HOLD se dibuja en Q.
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

## El plano

`public/plant/layout.webp` es el render de la planta (1413 × 1113, vista superior recta, sin perspectiva). `src/plant-map/layout.ts` tiene,
en pixeles de esa imagen, las 36 máquinas (`M01`…`M36`, izquierda→derecha, arriba→abajo) y los
pasillos. Las rutas se dibujan solo por pasillos (`src/plant-map/aisle-path.ts`, Dijkstra sobre el
grafo de pasillos). Si el render cambia, hay que volver a medir esas coordenadas.
