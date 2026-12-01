# Argos 2.0 — Inteligencia operativa

Etapa del 2026-12-01. Argos pasa de **mostrar datos** a **ayudar a interpretarlos**, sin tocar el
motor: fórmulas, definiciones, fuentes, frecuencias, permisos, algoritmo del planeador y geometría
del mapa siguen iguales. Lo visual sigue `docs/DESIGN_SYSTEM.md`; las métricas, `docs/METRICAS.md`.

Cada pantalla responde una pregunta:

| Pantalla | Pregunta |
|---|---|
| Mapa | ¿Dónde está pasando algo? |
| Producción | ¿Cómo está funcionando la planta ahora? |
| Historial | ¿Qué pasó en el periodo? |
| Estadísticas | ¿Qué tendencias, cambios y conclusiones hay? |
| Planeador | ¿Qué debe pasar después y qué lo impide? |

## 1. Principios de los resúmenes derivados

- **Deterministas y probados.** Toda regla vive en un módulo puro con pruebas (vitest), nunca dentro
  de un componente: `src/insights/{map,production,history,statistics}.ts`,
  `src/planner/exceptions.ts`, `src/planner/now.ts`. Mismo dato → misma conclusión.
- **Sin IA ni servicios externos.** Ningún dato sale de la red de la planta.
- **Observación, no causa.** "DCM 12 bajó 719 disparos/día" es una observación; nunca se dice
  "falla". Los textos aclaran "no indica la causa" donde podría malinterpretarse.
- **Tipos de afirmación** (`InsightKind` en `src/insights/types.ts`): observación · comparación ·
  estimación (proyección, nunca resultado confirmado) · alerta.
- **Severidad ≠ dirección.** `critical` / `warning` solo con una regla que lo respalde (integridad de
  datos, meta comparable no alcanzada). `positive` / `negative` indican la dirección de un cambio, no
  su gravedad.
- **Distinciones obligatorias:** disparos ≠ piezas · scrap de Symphony ≠ piezas rechazadas por
  Calidad · estado (OK, Process, Fault, Down, Die setup, Offline) ≠ modo (PO, M, SA, A) ≠
  "corriendo" (≥ 1 disparo en la última hora) · Offline ≠ sin disparar · un dato faltante nunca es 0.

## 2. Jerarquía de información (todas las pantallas)

1. **Crítico:** alertas operativas, integridad de datos, excepciones del programa.
2. **Indicadores principales:** producción, scrap, máquinas activas, desempeño, metas.
3. **Analítico:** gráficas, tablas, distribuciones.
4. **Contexto:** fuentes, periodos, metodología, leyendas, marcas de tiempo.

Se marca con tamaño, peso, posición y agrupación, no solo con color.

## 3. Por pantalla

### Mapa (`src/app/plant-map.tsx`, `src/insights/map.ts`)

- `operationalAlerts` y `production` se calculan **una vez** por lectura. Las usan el panel de
  atención, la matriz, las etiquetas del mapa, Corriendo ahora, el resumen y la carga por
  departamento, así que nunca muestran cifras distintas.
- Orden del panel: Atención operativa → **Resumen de planta** (nuevo) → Corriendo ahora → Máquinas →
  Carga esperada por departamento → Almacén → Planta y leyenda.
- **Resumen de planta** (sustituye a las tarjetas "Tiros/Scrap total hoy", que estaban al final):
  - Corriendo X / 35 *en Symphony*.
  - Disparos hoy, desde 00:00.
  - Scrap hoy, con el % como valor principal y los disparos debajo.
  - Distingue los universos (35 máquinas en Symphony, 36 en el mapa, cuántas del mapa reporta
    Symphony). Si Symphony no responde, lo dice: no muestra ceros.
- **Atención operativa:** mismos criterios y severidad. "Ver todas (N)" despliega la lista completa
  dentro del panel sin perder el mapa. Clic = señala la máquina en el mapa. No hay "resolver" ni
  "descartar": una alerta sale solo cuando el dato deja de cumplir la regla.
- **Matriz de máquinas.** Cada celda tiene el mismo orden: nombre · ícono de severidad (de las
  mismas alertas) · punto verde de corriendo · chip de estado con el modo. Cada elemento ocupa su
  propio espacio fijo. El estado también está en texto para lector de pantalla.
- **Corriendo ahora y Máquinas** (pedido de la planta, 2026-12-01): un solo recuadro con dos
  pestañas. Muestra "Corriendo ahora" por defecto, y la pestaña elegida se conserva en cada recarga.
  El espacio liberado es para:
- **Próximos cambios de molde** (`src/planner/upcoming.ts`). Para cada máquina se toma la primera
  orden del programa del Planeador que no ha terminado y que necesita un molde distinto al que
  Symphony reporta montado ahora. Las fechas son las del Gantt (`planAll`); nada se recalcula.
  - Solo aparecen los cambios con **fecha planeada** (pedido del usuario, 2026-12-01). Se ordenan
    por fecha de inicio. Las órdenes sin rate no tienen fecha, y tampoco las que van detrás de
    ellas; esas se ven en las excepciones del Planeador.
  - "desde <fecha>" (ámbar) = la orden ya debía empezar y el molde aún no aparece montado. Es una
    observación: no la marca como "tarde".
  - Si no se sabe qué molde está montado, aparece "?".
  - Es un programa, no un cambio confirmado.
  - El mapa lee el programa solo para consultar (mismas consultas que el Planeador), y el servidor
    entrega solo la lista corta.
- **Etiquetas en el mapa.** Además de `SCRAP n%`, las alertas de paro o de comunicación llevan su
  etiqueta ("SIN DISP. 92 min" / "SIN COM."): roja si es crítica, amarilla si es advertencia.

### Producción (`src/app/produccion/production-view.tsx`, `src/insights/production.ts`, `src/ui/goal-progress.tsx`)

- **KPIs en una fila con jerarquía.** Primero 4 principales (Disparos hoy, Scrap, Máquinas
  corriendo, Desempeño); luego el bloque de metas; al final los secundarios (Moldes, Calidad última
  hora, Piezas = DATA GAP).
- **Scrap:** el % es el valor principal; debajo, los disparos, el periodo y la fuente. No hay meta de
  scrap.
- **`GoalProgress`.** Meta del día (6:00–6:00) y meta del turno, como barra, con este formato:
  "x / y disparos · z % de la meta". El numerador y la meta son del **mismo periodo**.
  - La marca vertical es **tiempo transcurrido** del día o del turno, no "producción esperada": la
    planta no ha definido un ritmo esperado, así que no se dice "atrasado".
  - La meta es dinámica: cambia con las máquinas que corren. Se explica en el bloque.
- **Desempeño por máquina:** azul Argos si ≥ 100 % del estándar, gris azulado si < 100 %. Nunca rojo:
  estar bajo el estándar no es por sí mismo una condición crítica.
- **Actividad (última hora).** Con disparos + sin disparos = el universo de Symphony. Se indica
  cuántas de cada grupo están Offline: Offline ≠ sin disparar.
- **Ejes.** `niceMax` pone el tope del eje con un 5 % de margen y en pasos finos y fijos (1 050 → 1 200,
  antes 2 000). Las barras siempre empiezan en 0.

### Historial (`src/app/historial/history-view.tsx`, `src/insights/history.ts`)

- La tabla principal, las barras de estado y los avisos de integridad no cambian.
- **Cambios de parte** se ajusta a su contenido: con muchos cambios hace scroll dentro del panel.
  Si no hay cambios y el registro está incompleto, lo dice: no tener cambios registrados no prueba
  que no los hubo.
- **Comportamiento destacado** (nuevo):
  - Secciones:
    - **Mayor proporción de Fault:** % del tiempo **registrado**, con su denominador.
    - **Menor cobertura de registro de estado.**
  - Con captura incompleta: "Basado en N h registradas de M; no representa todo el periodo".
  - "Tiempo en OK" no se presenta como tiempo productivo.

### Estadísticas (`src/app/estadisticas/statistics-view.tsx`, `operational-insights.tsx`, `src/insights/statistics.ts`)

- **Bug corregido:** el encabezado decía "Recolector al día · 15:01" en verde con el recolector parado
  desde el día anterior. Ahora la frescura se mide contra la hora de lectura del servidor. Si está
  viejo, el indicador pasa a ámbar y dice "Recolector sin datos desde <fecha hora>".
- Con el recolector viejo, las proyecciones (hoy, mes, semana, meta) dicen "sin lecturas recientes
  del recolector" y no se pintan de favorable o desfavorable.
- **Resumen del periodo** (`OperationalInsights`, columna derecha bajo Turnos): máximo 5 conclusiones,
  en este orden de prioridad (`PRIORITY`):
  1. Integridad: recolector, días vacíos sin confirmar, días con datos.
  2. Meta comparable: proyección de hoy y de la semana contra su meta. Son estimaciones.
  3. Cambios negativos: la mayor caída por máquina; tendencia de 28 días.
  4. Cambios positivos.
  5. Contexto: el turno con mayor ritmo **por hora**, porque los turnos duran 8.5, 8 y 7.5 h.
- El panel Cambios por máquina conserva el detalle; el resumen solo destaca el principal.
- La meta del día se dibuja como marca punteada gris pizarra (`CHART.goal`), para no confundirla con
  el promedio de 7 días (línea azul marino continua).

### Planeador (`src/app/planeador/*`, `src/planner/exceptions.ts`, `src/planner/now.ts`)

- **Excepciones:** `classifyExceptions` sobre el resultado de `planAll`, sin recalcular nada. Hay
  cuatro categorías, **no excluyentes y nunca sumadas**:
  - **Sin rate:** el molde de la orden no tiene rate. Se muestra el motivo exacto: no está en la
    tabla, le faltan cavidades, le faltan tiros por hora, o falta elegir el molde.
  - **Bloqueada:** tiene rate, pero va después de una orden sin rate en su máquina, así que no se sabe
    cuándo empieza. Se indica qué orden la bloquea.
  - **Tarde:** termina después de la fecha requerida.
  - **Sin máquina.**

  "N órdenes sin fecha" es el mismo conteo de antes: sin rate + bloqueadas, porque una orden está en
  una sola de las dos.
- **"Ver detalle"** abre un panel dentro de la página, con filtros por categoría. Es de solo lectura:
  "Ver en Moldes y rates" solo abre esa pestaña filtrada por el molde.
- **Línea de ahora.** Marca el instante actual de la planta (huso `PLANT_TIME_ZONE`) en las
  coordenadas "wall clock" del planeador. Se actualiza cada 60 s, no intercepta arrastrar y soltar, y
  solo aparece si la semana mostrada contiene hoy. No se usa para decidir si una orden está atrasada.
- **Barras de orden.**
  - Colores de urgencia propios (`--color-urgency-*`) y borde izquierdo de 3 px.
  - El ancho es siempre la duración real, sin ancho mínimo.
  - La banda verde es lo que corrió de verdad según Symphony: otra dimensión, distinta de lo
    programado.
- **Cuadrícula menos dominante.** Divisiones suaves; la columna de hoy en azul muy claro; el domingo
  con su trama.
- **Bug corregido:** buscar un número de pieza tumbaba la página (`runsOf` se usaba antes de
  declararse).

## 4. Criterios nuevos (documentados, revisables)

| Constante | Valor | Dónde | Por qué |
|---|---|---|---|
| `COLLECTOR_STALE_MS` | 3 min | `src/insights/statistics.ts` | 3 ciclos del trabajo `estado` (60 s); misma idea que las 3 recargas del mapa |
| `MAX_INSIGHTS` | 5 | `src/insights/statistics.ts` | 3–5 conclusiones; caben en la columna |
| `COMPARABLE_MIN_SHARE` | 50 % | `src/insights/history.ts` | una proporción sobre pocos minutos no se compara con una sobre todo el periodo |
| `COVERAGE_SPREAD_MIN` | 1 punto | `src/insights/history.ts` | si todas tienen la misma cobertura no se ordena (sería ruido) |
| `TOP_N` | 3 | `src/insights/history.ts` | máximo por sección |
| `niceMax` | +5 %, pasos 1/1.2/1.6/2/2.4/3/4/5/6/8 × 10ⁿ | `src/ui/charts.tsx` | barras con más altura útil; etiquetas del eje enteras; no salta en cada recarga |

Son defaults técnicos, no reglas de la planta. Si Producción o Calidad definen otros, se cambian
ahí.

## 5. Reglas de negocio pendientes (no se decidieron)

- Día oficial para "hoy" en Mapa y Producción: se usa el día calendario desde las 00:00. El Stoppage
  Report cuenta de 6:00 a 6:00.
- ¿Se quiere comparar el avance contra un ritmo esperado (por ejemplo, lineal) y marcar "atrasado"?
  Hoy solo se muestra el tiempo transcurrido.
- Meta de scrap: no existe, por eso no se muestra.
- Capacidad de las áreas AD del almacén: sin definir, por eso la ocupación cubre solo los racks A–M.
- Las excepciones del planeador cuentan todo el programa, no solo la semana mostrada.
- Un día del rango sin reporte guardado, que no es un día vacío sin confirmar: hoy se muestra como
  información, no como problema de integridad.
- Una proyección que alcanza la meta se muestra como `positive`. Confirmar si debe ser neutral.

## 6. Layout

- Mapa, Producción, Historial y Estadísticas caben en una pantalla, sin scroll de página, de
  1280×720 a 2560×1440 (medido el 2026-12-01). Las listas largas hacen scroll dentro de su panel.
  El planeador hace scroll de página a propósito (36 filas); la barra de navegación queda fija.
- **Regla técnica:** todo contenedor con scroll interno lleva `relative`. Sin eso, las etiquetas
  `sr-only` (posición absoluta) de las filas ocultas escapan del recorte y estiran la página. Esa
  era la causa del scroll en Producción a 1366×768.
- El indicador de desarrollo de Next está apagado (`devIndicators: false`): la planta usa Argos por
  `next dev`.
