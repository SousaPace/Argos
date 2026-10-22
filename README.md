# IRL Tracking

Mapa de planta "en vivo": muestra dónde está cada carga, la ruta que debe seguir y su siguiente
paso, dibujados sobre el render real de la planta.

Proyecto **separado de Atlas**. Lee la base de datos de Atlas en **solo lectura** (nunca escribe)
y no comparte código con Atlas. Las reglas que replica (estado visual de la carga, código con
revisión) están en `src/atlas/status.ts` y deben seguir a Atlas si cambian allá.

## Qué muestra

- **Estado de máquinas en vivo**: las 36 máquinas (nombradas por la planta, posición por posición)
  llevan una etiqueta con el color de su estado y su modo, leídos de la pantalla de
  máquinas DCM (`SYMPHONY_URL`, solo lectura: la misma llamada que hace esa pantalla). Colores y
  etiquetas copiados de esa pantalla: OK azul, Process amarillo, Fault rojo, Down naranja, Die setup
  morado, Offline negro. Los nombres por posición están en `src/plant-map/machine-names.ts` (ojo: el
  serial no siempre es el nombre, p. ej. DCM 39 = `DB4004`). Clic en una máquina del mapa: abre su
  detalle, igual que en esa pantalla (máquina, molde/parte, última hora, disparos por hora/día y por
  turno). Clic en una máquina de la lista: la señala en el mapa.
- **Cargas (ATLAS, solo lectura)**: en piso, HOLD/bloqueadas, pre-almacén y almacén, en el panel.
- **Planta**: personal (311), montacargas (5, simulado), máquinas, cuarentenas y almacenes.
- **Simulación decorativa**: montacargas que hacen viajes (fusión → máquinas → almacén), personas
  caminando y trabajando, y conteo de cajas en cuarentena/almacén. Marcado como simulado; no lee ni
  escribe nada.

La pantalla cabe completa sin scroll y se actualiza sola cada 15 s.

### Límites conocidos

- DCM 32, 33 y 36 no están en la pantalla DCM: se ven sin estado (etiqueta blanca punteada).
- Las cargas aún no se dibujan en el plano: falta saber qué máquina física corre cada proceso.
- **Sin login**: la app no tiene autenticación. No exponerla fuera de la red de planta.

## Desarrollo

```bash
pnpm install
cp .env.example .env   # ATLAS_DATABASE_URL apuntando a la base de Atlas
pnpm dev               # http://localhost:3000
pnpm test && pnpm typecheck && pnpm lint
```

**Compartir por la red de planta** (http://10.80.61.96:3000, la IP de esta PC): el servidor escucha
en `0.0.0.0` (IPv4: sin eso Windows solo lo alcanza por IPv6 y el reenviador falla). Windows pasa el
tráfico de su IP a WSL con el reenviador de `kpis-financieros`, sin administrador y con la regla de
firewall "Atlas" (puerto 3000):

```powershell
powershell -ExecutionPolicy Bypass -File C:\Users\q6ujxs1\works\kpis-financieros\windows\compartir-wsl.ps1 -Reenviador -Port 3000
```

Se cae al reiniciar Windows: hay que volver a correr `pnpm dev` y el reenviador.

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
