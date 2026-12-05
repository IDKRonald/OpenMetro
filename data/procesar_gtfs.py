"""
Metro sin Barreras - frecuencias reales por hora y sentido desde el GTFS del Metro de Medellin.

Uso:
    python procesar_gtfs.py raw/gtfs out/red.json [out/frecuencias.json]

Entrada: carpeta con el GTFS descomprimido (trips.txt, stop_times.txt, stops.txt, routes.txt, calendar.txt)
y la red ya construida por construir_red.py (para asignar cada parada GTFS a un nodo de la red).

Salida: frecuencias.json. Para cada linea, sus patrones de viaje (lista ordenada de nodos en un sentido) y,
por tipo de dia, cuantos trenes/vehiculos salen de cada parada en cada hora. Con eso la app sabe cada cuanto
pasa un tren en ESE sentido, a ESA hora y en ESA estacion (incluye los trenes que no van hasta el final).

Solo se usan las frecuencias. Los tiempos de recorrido del GTFS no se usan: el patron principal de la
Linea A dice 28 min de Niquia a La Estrella y el del tranvia 10 min, muy por debajo de los tiempos oficiales
(42 y 19 min) y de los otros patrones del mismo archivo.
"""
import csv
import json
import math
import sys
from collections import defaultdict
from pathlib import Path

RUTAS = {"LA": "A", "LB": "B", "TA": "T", "L1": "1", "L2": "2", "LO": "O",
         "LH": "H", "LJ": "J", "LK": "K", "LL": "L", "LM": "M", "LP": "P"}
SERVICIOS = {"Laboral": "habil", "Sabado": "sabado", "Domingo-Festivo": "domingo"}
RADIO_M = 400  # una parada GTFS se asigna al nodo de su linea mas cercano, si esta a menos de esto


def leer(carpeta, nombre):
    with open(Path(carpeta) / nombre, encoding="utf-8-sig", newline="") as f:
        return [{k.strip(): (v or "").strip() for k, v in r.items()} for r in csv.DictReader(f)]


def haversine(lon1, lat1, lon2, lat2):
    lon1, lat1, lon2, lat2 = map(math.radians, (lon1, lat1, lon2, lat2))
    h = math.sin((lat2 - lat1) / 2) ** 2 + math.cos(lat1) * math.cos(lat2) * math.sin((lon2 - lon1) / 2) ** 2
    return 2 * 6371000 * math.asin(math.sqrt(h))


def segundos(t):
    h, m, s = map(int, t.split(":"))
    return h * 3600 + m * 60 + s


def main(gtfs, red_path, salida="out/frecuencias.json"):
    red = json.loads(Path(red_path).read_text(encoding="utf-8"))
    nodos_linea = defaultdict(list)
    for n in red["nodos"]:
        nodos_linea[n["linea"]].append(n)

    trips = {t["trip_id"]: t for t in leer(gtfs, "trips.txt")
             if t["route_id"] in RUTAS and t["service_id"] in SERVICIOS}
    paradas = {s["stop_id"]: s for s in leer(gtfs, "stops.txt")}
    cal = leer(gtfs, "calendar.txt")
    vigencia = f"{min(c['start_date'] for c in cal)} a {max(c['end_date'] for c in cal)}"

    # Parada GTFS -> nodo de la red (por linea, el mas cercano)
    asignar, sin_nodo = {}, set()
    def nodo_de(linea, stop_id):
        k = (linea, stop_id)
        if k not in asignar:
            s = paradas[stop_id]
            lon, lat = float(s["stop_lon"]), float(s["stop_lat"])
            cand = [(haversine(lon, lat, n["lon"], n["lat"]), n["id"]) for n in nodos_linea[linea]]
            d, nid = min(cand) if cand else (math.inf, None)
            asignar[k] = nid if d <= RADIO_M else None
            if asignar[k] is None:
                sin_nodo.add(f"{linea}:{stop_id} {s['stop_name'][:30]} ({d:.0f} m)")
        return asignar[k]

    viajes = defaultdict(list)
    with open(Path(gtfs) / "stop_times.txt", encoding="utf-8-sig", newline="") as f:
        for r in csv.DictReader(f):
            if r["trip_id"] in trips:
                viajes[r["trip_id"]].append((int(r["stop_sequence"]), r["stop_id"].strip(), segundos(r["departure_time"].strip())))

    # Patron = secuencia de nodos de un viaje. Conteo[patron][tipo_dia][i][hora] = salidas desde la parada i
    conteo = defaultdict(lambda: defaultdict(lambda: None))
    for tid, s in viajes.items():
        t = trips[tid]
        linea, td = RUTAS[t["route_id"]], SERVICIOS[t["service_id"]]
        s.sort()
        seq = []
        for _, stop, sal in s:
            nid = nodo_de(linea, stop)
            if nid and (not seq or seq[-1][0] != nid):
                seq.append((nid, sal))
        if len(seq) < 2:
            continue
        clave = (linea, tuple(n for n, _ in seq))
        if conteo[clave][td] is None:
            conteo[clave][td] = [[0] * 24 for _ in seq]
        for i, (_, sal) in enumerate(seq):
            conteo[clave][td][i][(sal // 3600) % 24] += 1

    lineas = defaultdict(list)
    for (linea, seq), por_td in conteo.items():
        lineas[linea].append({"paradas": list(seq), "salidas": {td: v for td, v in por_td.items() if v}})
    for linea in lineas:  # patrones con mas viajes primero
        lineas[linea].sort(key=lambda p: -sum(sum(sum(x) for x in v) for v in p["salidas"].values()))

    out = {
        "fuente": "GTFS Metro de Medellín (horarios programados), vigencia " + vigencia,
        "vigencia": vigencia,
        "lineas": dict(sorted(lineas.items())),
    }
    Path(salida).parent.mkdir(exist_ok=True)
    Path(salida).write_text(json.dumps(out, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    print(f"Vigencia del GTFS: {vigencia}")
    for linea, pats in sorted(lineas.items()):
        print(f"Linea {linea}: {len(pats)} patrones")
    sin_linea = set(RUTAS.values()) - set(lineas)
    if sin_linea:
        print("AVISO: lineas de la red sin datos en el GTFS:", sorted(sin_linea))
    if sin_nodo:
        print("AVISO: paradas GTFS sin nodo cercano en la red:", sorted(sin_nodo))
    print("Guardado en", salida)


if __name__ == "__main__":
    if len(sys.argv) < 3:
        sys.exit(__doc__)
    main(*sys.argv[1:4])
