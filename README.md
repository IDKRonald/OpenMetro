# Metro sin Barreras

**Pregunta:** ¿A qué hora y por qué ruta puede viajar con menos aglomeración en el Sistema Metro de Medellín?

**Adicionalmente se plantea una nueva pregunta para siguientes versiones del software:**

¿A qué hora y por qué ruta puede viajar con menos aglomeración en el Sistema Metro de Medellín una persona con discapacidad, movilidad reducida, un adulto mayor o un acompañante?

**URL pública:** _https://web-ebon-theta-39.vercel.app/_ · **Video:** _https://youtu.be/W8P46C4TBoo_ · **Autores:** Maria José Laverde, Simón Urrego, Juan Pablo Botero, Ronald Hernández (Datos, producto, front y back)

## Qué hace
1. **Calcula rutas** entre dos estaciones: la más rápida o la de **menos aglomeración** a la hora elegida.
2. **Recomienda horas tranquilas** por línea y tipo de día, con la afluencia por hora.
3. **Tomy, el asistente con IA (Gemini)**, responde en lenguaje natural. *La IA no inventa cifras*: solo elige qué función llamar (`calcular_ruta`, `recomendar_horas`, `afluencia_hora`, `info_linea`, `buscar_estacion`) y redacta; todos los números salen de funciones deterministas en `web/lib/metro.ts`. Tomy conoce lo que la persona eligió en la app (estaciones, día y hora), y cuando calcula una ruta la muestra en el mapa y en la pestaña Ruta.
4. Interfaz accesible y minimalista: buscador de estaciones con nombres reales agrupados por línea (patrón *combobox* de WAI-ARIA, se usa con teclado y lector de pantalla), botón de texto grande, contraste AA, foco visible, enlace "saltar al buscador", tabla oculta con los datos del gráfico, regiones `aria-live` y animaciones que se apagan con `prefers-reduced-motion`.

## Hallazgos
- En día hábil, la **línea A** lleva **68,5 % menos pasajeros a las 10:00** que en su hora pico (17:00): 23.654 frente a 74.981 por hora, en promedio de 2025–2026.
- Los **cables H, J, K y P tienen su pico a las 6:00**, no por la tarde. La línea H lleva 84,9 % menos pasajeros a las 15:00. Para quien vive en ladera, la hora a evitar es la madrugada.
- **Índice de presión** (pasajeros por hora ÷ capacidad por hora y sentido): el **Metroplús 1 a las 6:00 (2,81)** es la franja más presionada del sistema frente a su capacidad. Es un índice *relativo*, no un % de ocupación (ver supuestos).
- Dato que no existe: las capas abiertas **no tienen inventario de accesibilidad por estación** (ascensores, rampas). La única afirmación citable es la del mapa oficial: *"Todas las estaciones cuentan con al menos un ingreso accesible"*.

## Fuentes y licencias
| Fuente | Uso | Licencia | Corte |
|---|---|---|---|
| Metro de Medellín, Datos Abiertos: *Afluencia Metro 2019–2026* (xlsx) | Pasajeros por línea, día y hora | CC BY-SA 4.0 | 31/07/2026 |
| Metro de Medellín: capas *Estaciones Sistema Metro* y *Líneas Sistema Metro* (GeoJSON) | Red y mapa | CC BY-SA 4.0 | Descarga 01/12/2026 |
| Metro de Medellín: GTFS (horarios programados) | Trenes por hora, por sentido y por estación | Citar la fuente | 31/12/2024 |
| Metro de Medellín: lámina *Datos del Sistema* | Tiempo de recorrido, frecuencia y capacidad por línea | CC BY-SA 4.0 | 16/06/2021 |
| Metro de Medellín: *Mapa Metro* | Nota de accesibilidad | CC BY-SA 4.0 | — |
| OpenStreetMap | Mapa base | ODbL | — |

## Limpieza (`data/`)
- `limpiar_afluencia.py`:
  - Encabezado en dos filas; las horas se pasan de columnas a filas.
  - Se quitan las filas de totales y las horas sin servicio: 44.023 valores nulos.
  - **Fechas guardadas como número de serie de Excel** en 2021.
  - **Fecha mal digitada**: en el archivo de 2023, la línea B del 01/01 aparece con fecha 01/01/2024; se corrige el año.
  - La hoja del archivo de 2023 se llama "Afluencia_2022".
  - Resultado: 557.157 registros limpios.
- `construir_red.py`:
  - Limpia el nombre de cada estación desde el campo `label` ("Estación Acevedo (Línea A)" → "Acevedo"; "Parada Barrio Pilarica CL 73 x CR 72A" → "Pilarica"). El campo `estacion` es un código numérico, no un nombre.
  - Une en un solo nodo los puntos de ambos sentidos de cada estación.
  - Ordena las estaciones a lo largo del trazado.
  - Reparte el tiempo oficial de recorrido de cada línea según la distancia.
  - Transbordo = mismo nombre a menos de 700 m, o menos de 250 m entre estaciones.
- `web/lib/metro.ts` (al calcular cada ruta, según día, hora y sentido):
  - Subir a un tren (en el origen o tras un transbordo de 3 min de caminata) cuesta medio intervalo entre trenes **a esa hora, en ese sentido y en esa estación**, según el GTFS (solo cuentan los trenes que llegan hasta donde te bajas).
  - Hora pico: 15 s más por estación cuando el tren va lleno (presión ≥ 1,2; proporcional desde 0,6).
  - Los tramos tienen dirección: el mismo tramo puede pesar distinto de ida y de vuelta según la hora.
  - Si el sentido va por encima de su capacidad, se suma la espera de dejar pasar 1 o 2 trenes.

**Supuestos y limitaciones:**
- Los festivos cuentan como día hábil.
- La afluencia es por línea, no por estación.
- La presión compara entradas en ambos sentidos con la capacidad por sentido.
- Los tiempos son estimados.
- Frecuencias: GTFS programado del Metro (`data/procesar_gtfs.py` → `web/data/frecuencias.json`), vigente del 31/12/2015 al 31/12/2024. Puede no reflejar cambios posteriores. Si una línea no tiene GTFS, el intervalo se estima: frecuencia pico × √(afluencia pico del día hábil ÷ afluencia de esa hora), con tope de 3 veces.
- Los tiempos de recorrido del GTFS no se usan: el patrón principal de la Línea A da 28 min de Niquía a La Estrella y el del tranvía 10 min, muy por debajo de los oficiales (42 y 19 min) y de los otros patrones del mismo archivo.
- Hora pico: no hay una medición publicada para Medellín. Los 15 s por estación salen de los tiempos de parada medidos en hora pico en la línea Victoria de Londres: 36–49 s en estaciones concurridas, menos de 35 s en las de poca gente (Tortainchai, Wong, Winslett y Fujiyama, *Transportation Research Record* 2676(3), 2022).
- No hay afluencia por sentido. Se supone viaje pendular: lunes a viernes de 5 a 9 a. m. el sentido hacia el centro (San Antonio) lleva 30 % más que el promedio y el contrario 30 % menos; de 4 a 7 p. m. al revés.
- La carga por sentido es un supuesto; las frecuencias por sentido sí son del GTFS (p. ej. en la tarde salen más trenes de Poblado hacia el norte que de Caribe hacia el sur).

## Cómo correrlo
```bash
cd data && pip install pandas openpyxl xlrd
python limpiar_afluencia.py raw/Afluencia_20*.xlsx
python construir_red.py raw/metro_sistema_estacion.geojson raw/Lineas_Sistema_Metro.geojson out/horas_por_linea.json
python procesar_gtfs.py raw/gtfs out/red.json   # GTFS descomprimido en raw/gtfs
cp out/*.json ../web/data/
cd ../web && npm install && npm run dev
```
**Llave de Gemini para Tomy** (opcional; sin ella la app funciona y Tomy avisa que no está configurado):
```bash
cd web && cp .env.example .env.local   # en Windows: copy .env.example .env.local
# abre .env.local y pon GEMINI_API_KEY=<tu llave de https://aistudio.google.com/apikey>
```
La llave solo la lee el servidor (`web/app/api/chat/route.ts`); nunca llega al navegador ni se sube a git (`.env*` está en `.gitignore`). En Vercel se pone en *Settings → Environment Variables*. `GEMINI_MODEL` permite cambiar el modelo (por defecto `gemini-3.5-flash-lite`). El servidor limita a 10 preguntas por minuto por persona para cuidar la cuota gratuita.

## Cómo usamos la IA
- **Claude Code** (agente de programación): se usó para escribir los scripts de limpieza y de red, para la lógica de rutas y para la interfaz. Cada resultado se revisó contra los datos reales.
- **Gemini** (Tomy, en la app; `gemini-3.5-flash-lite` por defecto): llama a herramientas deterministas; no calcula ni inventa cifras. Las instrucciones y herramientas de Tomy están en `web/lib/tomy.ts`.
