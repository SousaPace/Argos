# Argos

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
- **Ver no pide login**: cualquiera en la red ve mapa, producción, historial y planeador (solo los cambios piden usuario, ver [Acceso y roles](#acceso-y-roles)). No exponerla fuera de la red de planta.

## Desarrollo

```bash
pnpm install
cp .env.example .env   # ATLAS_DATABASE_URL apuntando a la base de Atlas
pnpm dev               # http://localhost:3000
pnpm test && pnpm typecheck && pnpm lint
```

**Compartir por la red de planta** (http://10.80.61.68:3000, la IP de esta PC): el servidor escucha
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

## Acceso y roles

Argos **siempre abre en el login** (`/entrar`, desde 2026-11-30, `src/proxy.ts`): cada vez que se
entra desde fuera (dirección escrita, favorito, pestaña nueva, otro sitio) va ahí, con o sin sesión;
moverse dentro de la app no se detiene. Con sesión abierta el login ofrece «Continuar». «Consultar
planta sin iniciar sesión» deja ver sin usuario. Ver sigue siendo libre (mapa, producción,
historial, estadísticas, planeador, exportar). Para **cambiar**
datos se entra en `/entrar` con el **usuario de Atlas** (misma contraseña; Argos solo lee
`app_user` y guarda sus propias sesiones en `argos_session`, 12 h). El rol y si el usuario está
activo se vuelven a leer de Atlas en cada petición. 5 intentos fallidos seguidos bloquean 5 min.

| Qué | Pantalla / API | Roles de Atlas |
|---|---|---|
| Capturar cajas del almacén FG | `/almacen`, `/api/warehouse` | Almacén (`WAREHOUSE`), Admin |
| Cambiar el planeador | `/planeador`, `/api/planner/*` | Planeador (`PLANNER`), Admin |
| Editar el plano | `/editor`, `/api/layout` | Admin |

La matriz está en `src/auth/permissions.ts`; el servidor revisa cada escritura (`denied()` en
cada ruta). Los usuarios se dan de alta en Atlas, no aquí.

## Historial (base propia)

La pantalla DCM solo da en vivo las últimas 24 h y 10 días. Para estadísticas, Argos guarda
su propio historial en **otra base de datos** (`IRL_DATABASE_URL`, nunca la de Atlas):

| Tabla            | Qué guarda                                                                 | De dónde |
| ---------------- | -------------------------------------------------------------------------- | -------- |
| `machine_state`  | Intervalos de estado / modo / molde / parte de cada máquina (muestra c/min) | en vivo  |
| `machine_hour`   | Disparos, scrap y arranque por máquina y hora (se reescriben las últimas 24 h). `source`: `live` o `disparos` (recuperada, scrap y arranque vacíos) | en vivo / historial por disparo |
| `machine_day`, `plant_day` | Disparos por día natural (00:00–24:00), por máquina y de planta | en vivo  |
| `report_shift`   | Por día de producción (6:00 → 6:00) y turno 1–3 de Symphony: primer/último disparo, disparos, paros, paro más largo, tiempo parado | Stoppage Report |

Se guarda lo que dice cada fuente, sin reglas de turno propias: OJO, la pantalla en vivo usa turnos
23–7 / 7–15 / 15–23 y el Stoppage Report usa 6:00–14:30 / 14:30–22:30 / 22:30–6:00.

```bash
pnpm db:migrate                       # crea / actualiza las tablas
pnpm collector                        # recolector: dejarlo corriendo siempre (logs/collector.log)
pnpm backfill --from 2023-10-15       # carga el Stoppage Report histórico (reanudable)
pnpm recover:hours                    # reconstruye las horas que falten contando cada disparo (reanudable)
```

El historial de Symphony empieza entre el 16 oct y el 15 nov de 2023 (antes: vacío o error 500).
El backfill va de una petición a la vez con pausa, para no cargar el servidor de planta (~3 h para
3 años). Si el recolector se cae menos de 24 h, al volver rellena solo las horas; el estado
minuto a minuto de ese hueco no se recupera.

**Horas perdidas (recolector apagado más de 24 h):** `pnpm recover:hours` las reconstruye desde el
historial disparo por disparo de Symphony (`DetailMethods.asmx/GetSpcForTimeline`, la pantalla
«Machine Activity»), que llega hasta 2023. Trabaja por día de producción con Stoppage Report, solo
escribe horas que faltan (o la última hora en vivo que quedó a medias porque el recolector se
detuvo antes de cerrarla) y cuadra cada máquina-día contra el reporte (3-nov-2026: coincide
exacto o ±1). Esa fuente no trae scrap ni arranque: quedan vacíos (desconocidos), nunca 0, y el %
de scrap solo usa horas con scrap conocido. Días con reporte vacío y máquinas que el reporte no
lista no se escriben. Log: `logs/recover-hours*.log`.

## Métricas: definiciones y auditoría

Qué significa cada cifra, de qué fuente sale, cómo se calcula y qué tan confiable es (captura por
máquina-hora, concordancia entre fuentes y validez semántica): [`docs/METRICAS.md`](docs/METRICAS.md).
`pnpm audit:metrics` lo verifica contra la base real (solo lectura). El «scrap» de Symphony todavía
no está confirmado como piezas rechazadas.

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

## Eficiencia de las mesas de acabado

Sobre la fila de mesas («Mesa con piezas») del plano, el mapa muestra SOLO la eficiencia total del
turno que corre, tal como la publica la app de Eficiencia (`works/eficiencia`, otro proyecto):
`GET {EFICIENCIA_URL}/api/turno-actual`, contrato versión 1 acordado el 5-nov-2026. Argos nunca lee
su base ni recalcula: solo muestra `total.efficiency` (1 decimal) con el color de `level` (< 80 %
rojo, 80–85 % amarillo, > 85 % verde), «—» si aún no hay horas capturadas y «sin datos» si no
responde u otra versión. El navegador lo pide a `/api/eficiencia` cada 30 s (10 s tras una falla,
espera hasta 9 s; un dato bueno se conserva 2 min), así el mapa nunca espera a Eficiencia. El
detalle (por mesa, hora, día, paros) es el tablero de Eficiencia: clic abre
`EFICIENCIA_PUBLIC_URL` si está configurada (hoy no: su puerto 3001 no está abierto a la red).

## Almacén de FG (captura manual)

`/almacen` (no está en el menú; sin clave desde el 4-nov-2026) captura las cajas que ya están en el almacén de producto
terminado. Reglas de la planta (2026-11-04):

- Cada fila de racks del plano es UN rack, nombrado por su etiqueta («A/B» … «M»); cada letra es un
  lado. Solo los racks con letras son del almacén.
- Cada lado tiene 30 posiciones (A1 … A30; no se dibujan en el plano) y en cada posición caben 6
  cajas: 180 por lado (A/B = 360, M = 180). No deja guardar una 7.ª caja en una posición.
- Un registro = una caja: WIP o FG, número de pieza (lista del catálogo de Atlas; si no está, se
  guarda con aviso), paso de la ruta de Atlas donde se quedó (WIP), rack, lado y posición, fecha en
  que se añadió, número y fecha de la shop order. «Cajas iguales» guarda N copias.
- Solo tipo, rack y lado son obligatorios: lo que no se sepa se deja vacío y la caja se marca
  «Incompleta» con lo que le falta (captura, mapa y detalle del rack).
- Shop order: siempre `424####/1`; solo se escriben los 4 dígitos.
- «Editar» carga la caja en el formulario y guarda la corrección (`updated_at`, migración 007).
- Borrar pide motivo y solo marca la caja (`removed_at`), no la elimina.

Se guarda en la base de Argos (`warehouse_box`, migraciones 004–006), NO en Atlas. En el mapa cada
rack es una barra de progreso (marco = capacidad, relleno = ocupación) con su porcentaje; los
números van en el globo al pasar el mouse y en el detalle (clic). El panel del mapa resume el
almacén: cajas, WIP, FG, ocupación e incompletas (`src/warehouse/`).

## El plano

**Desde el 3-nov-2026 el mapa en vivo dibuja el plano oficial del editor** (`/editor` → «Guardar
como plano oficial» → `data/plant-layout.json`, con historial en `data/layout-history/`). Se lee en
cada actualización: lo que se guarda aparece en el mapa en ≤ 15 s. El dibujo es el mismo código del
editor (`src/editor/render.tsx`). Cada pieza con etiqueta «DCM n» es esa máquina: su etiqueta toma
el color de estado de Symphony (serial por nombre según `machine-names.ts`; si no está ahí, por
nombre). La simulación de montacargas usa los pasillos azules del plano (las puntas a < 40 px de otro
pasillo se «sueldan»; se usa la red conectada más grande), los almacenes y cuarentenas son las piezas
de almacén / cuarentena, y la recolección de aluminio es fusión central (`src/plant-map/geometry.ts`).
Sin plano guardado, el mapa vuelve al render de abajo.
En el mapa: rueda del mouse = acercar / alejar (alrededor del cursor), arrastrar = moverse,
botones + / − / «Ajustar» (todo el plano); la vista se conserva entre actualizaciones
(`src/app/pan-zoom.tsx`). Las rutas punteadas de los montacargas simulados están ocultas
(`showRoutes` en `simulation.tsx`), y los pasillos de montacargas (azules) no se dibujan en el mapa en vivo: solo en el editor; la simulación los sigue usando.

`public/plant/layout.webp` es el render de la planta (1414 × 1113, versión del 29 oct 2026, vista superior recta, sin perspectiva). `src/plant-map/layout.ts` tiene,
en pixeles de esa imagen, las 36 máquinas (`M01`…`M36`, izquierda→derecha, arriba→abajo) y los
pasillos. Las rutas se dibujan solo por pasillos (`src/plant-map/aisle-path.ts`, Dijkstra sobre el
grafo de pasillos). Si el render cambia, hay que volver a medir esas coordenadas.
