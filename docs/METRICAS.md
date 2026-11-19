# Métricas de producción y scrap — definiciones y procedencia

Auditoría del 29 oct 2026. Este documento dice **de dónde sale cada cifra**, cómo se calcula y qué tan
confiable es. El código central está en `src/metrics/`; la auditoría reproducible contra la base real
es `pnpm audit:metrics [--from AAAA-MM-DD] [--to AAAA-MM-DD]` (solo lectura).

IRL Tracking **nunca escribe en Atlas** ni en Symphony. Todo lo de aquí sale de la base propia de IRL
(`IRL_DATABASE_URL`), llenada por el recolector desde Symphony.

## Fuentes

| Fuente | Tabla | Qué es | Ventana |
|---|---|---|---|
| Symphony en vivo, por hora | `machine_hour` | Arreglos de 24 h de la pantalla DCM (`hSh` disparos, `hSch` scrap, `hSth` arranque), guardados por hora. Se reescriben las últimas 24 h: un apagón del recolector de **más** de 24 h deja horas sin dato para siempre | Hora de reloj, hora local de planta |
| Symphony, historial por disparo | `machine_hour` (`source = 'disparos'`) | Cada disparo con su hora (`GetSpcForTimeline`), contado por hora con `pnpm recover:hours` para horas que el recolector no guardó. **Sin scrap ni arranque** (NULL = desconocido). Cuadra con el Stoppage Report por máquina-día (exacto o ±1) | Hora de reloj, hora local de planta |
| Symphony en vivo, por día | `machine_day` | Arreglo de 10 días de disparos por máquina (sin scrap por máquina: Symphony manda ceros) | Día calendario 00:00–24:00 |
| Stoppage Report | `report_day`, `report_shift` | Reporte de paros de Symphony: disparos, paros, paro más largo y tiempo parado por máquina y turno | Día de producción **del reporte**, 6:00→6:00, sus turnos 6:00–14:30 / 14:30–22:30 / 22:30–6:00 |
| Symphony en vivo, ahora | (no se guarda) | Lo que la pantalla DCM muestra en este momento | Según el campo |

Zona horaria: `America/Mexico_City` (sin horario de verano desde 2022), en todo el sistema.

## Definiciones de Symphony

| Campo | Significado | Estado |
|---|---|---|
| `hSh` disparos | Disparos de la máquina en la hora | **Confirmado**: el código de la pantalla DCM lo trata como total, y coincide con el Stoppage Report (±0.03 % en los días completos) |
| `hSch` scrap | Subconjunto de los disparos que Symphony clasifica como scrap; buenos = total − scrap | **Pendiente con Calidad**: no equivale a «fuera de límite» (`nP`) ni a «con falla» (`nF`); no se sabe qué evento lo marca. **No se convierte a piezas ni a dinero** |
| `nOk` / `nP` / `nF` | Últimos 60 min: OK / fuera de límite de proceso / con falla | Estado de **proceso**, no scrap. En el detalle de máquina se rotula «Última hora · proceso» |
| `std` estándar/h | Disparos estándar por hora configurados en Symphony | Fuente: Symphony. Solo guarda el actual; el recolector lo guarda por día |
| `perf` desempeño | Fracción contra el estándar | Promedio de planta = promedio simple de Symphony (no ponderado), se rotula así |

Disparos **no son piezas**: falta el maestro de cavidades por molde (22 de 29 moldes conocidos).

## Fórmulas (src/metrics)

- **Universo de máquinas** (`machines.ts`): todas las entradas que Symphony reporta, **estén o no en el
  mapa**. La DCM 47 (productiva, sin lugar en el render) se incluye; la DA6005 (segunda entrada de
  «DCM 51» en Symphony, sin datos nunca) se incluye y se marca como duplicado. DCM 32, 33 y 36 están en
  piso pero Symphony no las captura: **sin dato**, nunca cero.
- **Cobertura por máquina-hora** (`hourly.ts`): esperado = horas de reloj que **empiezan** dentro de la
  ventana × máquinas del universo. Una fila guardada con 0 disparos es hora capturada; una fila
  ausente es hora **no capturada** (desconocida). Las horas en curso se cuentan y se marcan.
- **Disparos y scrap del periodo**: Σ sobre las máquina-hora capturadas. Si la captura no es completa,
  el total se muestra como «≥» y con su cobertura: es lo capturado, no el total real.
- **% de scrap**: Σ scrap ÷ Σ disparos **sobre las mismas máquina-hora** (nunca promedio de porcentajes). Las horas recuperadas (scrap desconocido) cuentan en disparos y captura, pero no en el % de scrap.
- **Promedio diario** (`report-days.ts`, Estadísticas): Σ disparos ÷ días **con producción** del
  Stoppage Report. Los días en que el reporte vino **vacío** se excluyen y se listan como «sin
  confirmar» hasta que Producción diga si fueron paro de planta. Los días nunca guardados son
  desconocidos.
- **Concordancia entre fuentes**: en cada día de producción que el historial por hora cubre completo,
  Σ `machine_hour` en la ventana 6:00→6:00 **del reporte** contra el total del Stoppage Report.
  Concuerda si difiere ≤ 0.1 %. (La ventana 6:00→6:00 se usa solo para comparar igual con igual; no es
  la definición oficial de «día» de la planta.)

## Confiabilidad: tres ejes separados (`quality.ts`)

1. **Captura**: completa (≥ 99.5 % de máquina-hora), parcial (≥ 80 %), insuficiente (< 80 %). Umbrales
   técnicos para rotular, no reglas de planta.
2. **Concordancia**: concuerda / difiere / no comparado (con el motivo).
3. **Semántica**: confirmada / pendiente. Hoy: disparos confirmados, scrap pendiente.

Una cifra con 100 % de captura y concordancia puede seguir siendo semánticamente dudosa (el scrap).

## Qué «día» usa cada pantalla (pendiente de definición oficial)

| Pantalla | Cifra | Ventana |
|---|---|---|
| Mapa | Tiros / scrap totales hoy, panel de departamentos «Hoy» | Día calendario desde 00:00 (Symphony en vivo) |
| Producción | Disparos hoy, scrap hoy | Desde 00:00 |
| Producción | Meta del día | Día de producción desde 6:00 (regla de planta del 23 oct 2026) |
| Estadísticas, plan semanal | Todo | Día de producción 6:00→6:00 del Stoppage Report |
| Historial | Todo | Ventana móvil de 24 h / 3 / 7 días que termina ahora |
| Turnos en vivo | Detalle de máquina | 23–7 / 7–15 / 15–23 (configurados en Symphony) |
| Turnos del reporte | Estadísticas | 6–14:30 / 14:30–22:30 / 22:30–6 |

No se cambia ninguna hasta que Producción fije la definición oficial.

## Validaciones automáticas

`hourly.ts` reporta, sin ocultarlas: filas duplicadas (se cuentan una vez), valores negativos, scrap
mayor que disparos, horas por encima de un tope plausible (posible salto de contador) y máquinas fuera
del universo. `pnpm audit:metrics` las imprime junto con la cobertura y la concordancia por día.

## Correcciones del 29 oct 2026

- **Recolector**: al reiniciar revisaba solo los últimos 3 días del Stoppage Report; un apagón de 4
  días dejó sin bajar el **23/10/2026**. Ahora revisa 31 días (`missingReportDays`, con pruebas). El
  23/10 se recuperó con `pnpm backfill` (idempotente: solo agrega días que faltan; +16,921 disparos,
  21 máquinas).
- **Estadísticas**: los 7 días de los últimos 90 con reporte vacío (13–15/08, 22/08, 13–15/09) se
  contaban como producción cero. Ahora se excluyen y se listan. Promedio de 90 días: 13,262 → 14,381
  por día con producción. Cambian también los promedios por día de la semana, los pronósticos y la
  base de comparación por máquina que incluían esos días.
- **Historial**: los totales de planta ahora incluyen todas las máquinas de Symphony (antes solo las 33
  del mapa: faltaba la DCM 47) y muestran la cobertura por máquina-hora.

## Pendiente de validación humana

1. Calidad: ¿qué evento marca un disparo como «scrap» en Symphony? ¿Es pieza física rechazada?
2. Producción: ¿los días con reporte vacío fueron paro de planta? (66 en toda la historia.)
3. Producción: ubicación física de la DCM 47 (para dibujarla en el mapa).
4. Producción / Dirección: definición oficial de «día» y de turnos para los indicadores.
5. Calidad / Ingeniería: cavidades de los moldes que faltan (y si las revisiones -00 / -01 son iguales).

## Atención operativa (panel de alertas del mapa)

Código: `src/alerts/` (reglas en `rules.ts`, un solo lugar para cambiarlas; pruebas en `alerts.test.ts`).
Se calcula en cada actualización con la pantalla DCM en vivo; cada alerta se identifica por tipo +
máquina, así una anomalía es una sola alerta y desaparece cuando la condición termina.

| Alerta | Advertencia | Crítica | Fundamento |
|---|---|---|---|
| Scrap (según Symphony) | ≥ 20 % del turno actual, desde 20 tiros | Además, el límite inferior de confianza del 95 % (Wilson) del scrap del turno está **arriba de lo normal de esa máquina** (sus otras horas de las últimas 24 h, mínimo 100 tiros) | 20 % / 20 tiros: regla de planta (27 oct 2026). El intervalo hace que el volumen cuente: 2 tiros no prueban nada, 1,000 sí |
| Paro (sin disparar) | ≥ 22 min sin disparar | ≥ 71 min | Stoppage Report, 90 días (medido 30 oct 2026): un paro promedio dura 6.8 min (p50), 21.5 (p90), 70.9 (p99). Solo máquinas que produjeron en las últimas 3 h |
| Sin comunicación | Offline en Symphony después de producir en las últimas 3 h | — | No se interpreta como paro. Las apagadas desde antes y DCM 32/33/36 no cuentan |

Orden: críticas primero, luego advertencias; dentro de cada una, por **tiros afectados** (tiros de
scrap del turno, o minutos parado × estándar/h de la máquina, o su ritmo reciente si no tiene
estándar) y luego por duración.

Limitaciones de los datos: el estado «Fault» de Symphony está encendido ~30 % de los minutos en que
las máquinas producen, y «Down» / «Die setup» nunca aparecen; por eso el paro se detecta por tiempo
sin disparar y **no se puede distinguir** mantenimiento, cambio de molde o paro programado. El scrap
sigue sin confirmar como piezas rechazadas.
