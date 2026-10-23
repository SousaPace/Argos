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

## Historial (base propia)

La pantalla DCM solo da en vivo las últimas 24 h y 10 días. Para estadísticas, IRL Tracking guarda
su propio historial en **otra base de datos** (`IRL_DATABASE_URL`, nunca la de Atlas):

| Tabla            | Qué guarda                                                                 | De dónde |
| ---------------- | -------------------------------------------------------------------------- | -------- |
| `machine_state`  | Intervalos de estado / modo / molde / parte de cada máquina (muestra c/min) | en vivo  |
| `machine_hour`   | Disparos, scrap y arranque por máquina y hora (se reescriben las últimas 24 h) | en vivo |
| `machine_day`, `plant_day` | Disparos por día natural (00:00–24:00), por máquina y de planta | en vivo  |
| `report_shift`   | Por día de producción (6:00 → 6:00) y turno 1–3 de Symphony: primer/último disparo, disparos, paros, paro más largo, tiempo parado | Stoppage Report |

Se guarda lo que dice cada fuente, sin reglas de turno propias: OJO, la pantalla en vivo usa turnos
23–7 / 7–15 / 15–23 y el Stoppage Report usa 6:00–14:30 / 14:30–22:30 / 22:30–6:00.

```bash
pnpm db:migrate                       # crea / actualiza las tablas
pnpm collector                        # recolector: dejarlo corriendo siempre (logs/collector.log)
pnpm backfill --from 2023-10-15       # carga el Stoppage Report histórico (reanudable)
```

El historial de Symphony empieza entre el 16 oct y el 15 nov de 2023 (antes: vacío o error 500).
El backfill va de una petición a la vez con pausa, para no cargar el servidor de planta (~3 h para
3 años). Si el recolector se cae menos de 24 h, al volver rellena solo las horas; el estado
minuto a minuto de ese hueco no se recupera.

## Estadísticas, pronósticos y exportación

- **Estadísticas** (`/estadisticas`, rango 30 d / 90 d / 1 año / todo): disparos por día con promedio
  de 7 días, día de la semana, turnos, máquinas, cambios por máquina (últimos 7 días vs sus 8
  semanas), y pronósticos: cierre de hoy, cierre del mes y próximos 7 días.
- **Exportar** (botones en Producción y Estadísticas → `/api/export?rango=…`): Excel con
  - «Reporte»: reporte de negocio en palabras (qué pasó, patrones, predicciones, límites);
  - «Pronóstico»: los cálculos con **fórmulas de Excel** sobre los datos de la hoja (auditables);
  - los datos reales: días de producción, turnos (detalle del Stoppage Report), máquinas ahora,
    días calendario con scrap, horas por máquina, estados de máquina; y «Léeme».

Métodos (`src/history/analytics.ts`, con pruebas): base = últimas 8 semanas cerradas; día futuro =
promedio del mismo día de la semana, rango ± 1 desviación estándar; hoy = lo producido + promedio
de cada turno restante ese día de la semana × la parte del turno que falta (escenario alterno: ritmo
de las últimas 3 horas); mes = cerrado + pendiente + hoy + pronóstico de cada día restante, margen en
cuadratura; tendencia = pendiente de mínimos cuadrados. 

**Metas (reglas de la planta, 23 oct 2026)** — `src/symphony/production.ts`, `src/symphony/shifts.ts`:

- Meta del día = Σ estándar por hora de las máquinas corriendo (≥ 1 disparo desde las 6:00) × 24 h.
- Meta de un turno = esa suma × horas del turno. Turnos = los configurados en Symphony
  (23–7, 7–15, 15–23).
- Plan semanal = lunes a sábado (el domingo no cuenta): meta del día × 6.
- Symphony solo conserva el estándar ACTUAL de cada máquina, así que el recolector lo guarda día por
  día (`machine_day_standard`); los días anteriores al 23 oct 2026 no tienen meta.

## El plano

`public/plant/layout.webp` es el render de la planta (1413 × 1113, vista superior recta, sin perspectiva). `src/plant-map/layout.ts` tiene,
en pixeles de esa imagen, las 36 máquinas (`M01`…`M36`, izquierda→derecha, arriba→abajo) y los
pasillos. Las rutas se dibujan solo por pasillos (`src/plant-map/aisle-path.ts`, Dijkstra sobre el
grafo de pasillos). Si el render cambia, hay que volver a medir esas coordenadas.
