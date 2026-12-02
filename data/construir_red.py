"""
Metro sin Barreras - construye la red (grafo) del Sistema Metro para calcular rutas.

Uso (solo libreria estandar, no requiere geopandas):
    python construir_red.py raw/estaciones.geojson raw/lineas.geojson [out/horas_por_linea.json]

Entradas:
  - "Estaciones Sistema Metro" descargada del portal como GeoJSON (campos: linea, estacion,
    sentido, sistema, label, tipo).
  - "Lineas Sistema Metro" como GeoJSON (campos: linea, itinerario, sistema).
  - Opcional: horas_por_linea.json (salida de limpiar_afluencia.py) para el indice de presion.
Constantes por linea: lamina "Datos del Sistema" del Metro de Medellin (actualizacion 16/06/2021).

Salidas (out/):
  red.json       nodos (estacion por linea) y aristas (viaje o transbordo) con minutos
  presion.json   pasajeros por hora / capacidad por hora y sentido (indice relativo, ver README)
"""
import json
import math
import re
import sys
import unicodedata
from collections import Counter, defaultdict
from pathlib import Path

OUT = Path("out")

# Lamina "Datos del Sistema" (Metro de Medellin, 16/06/2021)
LINEAS = {
    #     modo        min_recorrido  frecuencia_pico_min  capacidad_pas_hora_sentido
    "A": ("Metro", 42, 2 + 50 / 60, 48653),
    "B": ("Metro", 10.5, 3 + 50 / 60, 16231),
    "K": ("Cable", 9, 12 / 60, 3000),
    "J": ("Cable", 12, 12 / 60, 3000),
    "L": ("Cable", 15, 14 / 60, 1200),
    "H": ("Cable", 5, 13 / 60, 1800),
    "M": ("Cable", 4, 9 / 60, 2500),
    "P": ("Cable", 10, 11 / 60, 4000),
    "1": ("Metroplus", 45, 2 + 45 / 60, 3270),
    "2": ("Metroplus", 52, 4 + 17 / 60, 1417),
    "O": ("Bus", 45, 6, 800),
    "T": ("Tranvia", 19, 4 + 44 / 60, 3807),
}
CAMINATA_TRANSBORDO_MIN = 3     # supuesto documentado en README
RADIO_TRANSBORDO_M = 250        # estaciones de distinto nombre a menos de esto = transbordo peatonal
RADIO_MISMO_NOMBRE_M = 700      # mismo nombre en otra linea solo cuenta como transbordo si esta cerca


def norm(s) -> str:
    s = unicodedata.normalize("NFKD", str(s or "")).encode("ascii", "ignore").decode()
    return re.sub(r"\s+", " ", s).strip().upper()


def codigo_linea(v) -> str | None:
    """'Linea A', 'LINEA T-A', 'A', 'Línea 1' -> 'A', 'T', '1'"""
    n = norm(v).replace("LINEA", "").strip()
    n = {"T-A": "T", "TA": "T"}.get(n, n)
    return n if n in LINEAS else None


def props(f) -> dict:
    return {k.lower(): v for k, v in (f.get("properties") or {}).items()}


# Tildes que faltan en la capa oficial
CORRECCIONES = {"BERLIN": "Berlín", "CORDOBA": "Córdoba", "SANTA LUCIA": "Santa Lucía", "COLON": "Colón"}


def limpiar_nombre(label) -> str:
    """'Estación Acevedo (Línea A)' -> 'Acevedo'; 'Parada Barrio Pilarica CL 73 x CR 72A' -> 'Pilarica'."""
    n = re.sub(r"\s+", " ", str(label or "")).strip()
    n = re.sub(r"\s*\(L[IÍ]NEA [^)]*\)\s*$", "", n, flags=re.I)                 # sufijo "(Línea A)"
    n = re.sub(r"^(ESTACI[OÓ]N|PARADERO|PARADA)\s+", "", n, flags=re.I)
    n = re.sub(r"^INTEGRACI[OÓ]N\s+(ESTACI[OÓ]N\s+)?", "", n, flags=re.I)
    n = re.sub(r"^BARRIO\s+(?!COLOMBIA|COL[OÓ]N)", "", n, flags=re.I)            # "Barrio Laureles" -> "Laureles"
    n = re.sub(r"\s+(BUSES\s+)?((CR|CL|AV|TRANVERSAL|TRANSVERSAL)\s+\d.*)$", "", n, flags=re.I)  # direcciones
    n = n.strip()
    partes = n.split(" ", 1)
    if len(partes) == 2 and partes[0].upper() == "BARRIO":
        n = partes[0].capitalize() + " " + CORRECCIONES.get(norm(partes[1]), partes[1])
    n = CORRECCIONES.get(norm(n), n)
    return n[:1].upper() + n[1:]


def haversine(a, b) -> float:
    lon1, lat1, lon2, lat2 = map(math.radians, (*a, *b))
    h = math.sin((lat2 - lat1) / 2) ** 2 + math.cos(lat1) * math.cos(lat2) * math.sin((lon2 - lon1) / 2) ** 2
    return 2 * 6371000 * math.asin(math.sqrt(h))


def polilineas(geom) -> list[list]:
    if geom["type"] == "LineString":
        return [geom["coordinates"]]
    if geom["type"] == "MultiLineString":
        return geom["coordinates"]
    return []


def proyectar(p, linea) -> tuple[float, float]:
    """Devuelve (distancia_a_lo_largo_m, distancia_perpendicular_m) de p sobre la polilinea."""
    mejor, acum = (0.0, float("inf")), 0.0
    for a, b in zip(linea, linea[1:]):
        ax, ay, bx, by, px, py = *a[:2], *b[:2], *p[:2]
        dx, dy = bx - ax, by - ay
        t = 0.0 if dx == dy == 0 else max(0, min(1, ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy)))
        q = (ax + t * dx, ay + t * dy)
        seg = haversine(a[:2], b[:2])
        d = haversine(p[:2], q)
        if d < mejor[1]:
            mejor = (acum + t * seg, d)
        acum += seg
    return mejor


def main(est_path, lin_path, horas_path=None):
    OUT.mkdir(exist_ok=True)
    est = json.loads(Path(est_path).read_text(encoding="utf-8"))["features"]
    lin = json.loads(Path(lin_path).read_text(encoding="utf-8"))["features"]

    print("Ejemplo de atributos:", props(est[0]) if est else None)
    print("Valores de 'tipo':", Counter(props(f).get("tipo") for f in est).most_common())
    print("Valores de 'linea' (estaciones):", Counter(props(f).get("linea") for f in est).most_common())
    print("Valores de 'linea' (lineas):", Counter(props(f).get("linea") for f in lin).most_common())

    # 1) Geometria mas larga por linea (cubre todo el recorrido; ignora itinerarios parciales)
    geom = {}
    for f in lin:
        c = codigo_linea(props(f).get("linea"))
        if not c or not f.get("geometry"):
            continue
        for pl in polilineas(f["geometry"]):
            largo = sum(haversine(a[:2], b[:2]) for a, b in zip(pl, pl[1:]))
            if largo > geom.get(c, (0, None))[0]:
                geom[c] = (largo, pl)

    # 2) Una estacion por (linea, nombre): promedia puntos de ambos sentidos
    puntos = defaultdict(list)
    descartadas = Counter()
    for f in est:
        p = props(f)
        c = codigo_linea(p.get("linea"))
        # "estacion" es un codigo numerico (y cambia entre sentidos en la linea O): el nombre sale de "label"
        nombre = limpiar_nombre(p.get("label"))
        if not c or not nombre or not f.get("geometry") or f["geometry"]["type"] != "Point":
            descartadas[str(p.get("linea"))] += 1
            continue
        # Clave por nombre: une los puntos de ambos sentidos de la misma parada
        puntos[(c, norm(nombre))].append((f["geometry"]["coordinates"][:2], nombre))
    if descartadas:
        print("Puntos descartados por linea desconocida o sin geometria:", dict(descartadas))

    nodos = {}
    for (c, n), pts in puntos.items():
        lon = sum(p[0][0] for p in pts) / len(pts)
        lat = sum(p[0][1] for p in pts) / len(pts)
        nodos[f"{c}:{n}"] = {"id": f"{c}:{n}", "nombre": pts[0][1], "linea": c,
                             "modo": LINEAS[c][0], "lon": round(lon, 6), "lat": round(lat, 6)}

    # 3) Aristas de viaje: ordenar estaciones a lo largo de la linea
    aristas, avisos = [], []
    for c in LINEAS:
        ids = [i for i, nd in nodos.items() if nd["linea"] == c]
        if len(ids) < 2:
            avisos.append(f"Linea {c}: {len(ids)} estaciones, sin aristas")
            continue
        if c in geom:
            largo, pl = geom[c]
            pos = {i: proyectar((nodos[i]["lon"], nodos[i]["lat"]), pl) for i in ids}
            lejos = [nodos[i]["nombre"] for i in ids if pos[i][1] > 300]
            if lejos:
                avisos.append(f"Linea {c}: estaciones a >300 m del trazado: {lejos}")
            orden = sorted(ids, key=lambda i: pos[i][0])
            dist = lambda a, b: abs(pos[b][0] - pos[a][0])
        else:  # sin trazado: orden por vecino mas cercano desde el extremo
            avisos.append(f"Linea {c}: sin geometria en capa de lineas, orden aproximado")
            ini = max(ids, key=lambda i: max(haversine((nodos[i]["lon"], nodos[i]["lat"]),
                                                       (nodos[j]["lon"], nodos[j]["lat"])) for j in ids))
            orden, resto = [ini], set(ids) - {ini}
            while resto:
                u = orden[-1]
                v = min(resto, key=lambda j: haversine((nodos[u]["lon"], nodos[u]["lat"]),
                                                       (nodos[j]["lon"], nodos[j]["lat"])))
                orden.append(v)
                resto.remove(v)
            dist = lambda a, b: haversine((nodos[a]["lon"], nodos[a]["lat"]), (nodos[b]["lon"], nodos[b]["lat"]))
        tramos = [(a, b, dist(a, b)) for a, b in zip(orden, orden[1:])]
        total = sum(t[2] for t in tramos) or 1
        for a, b, d in tramos:  # tiempo oficial de recorrido repartido por distancia
            aristas.append({"a": a, "b": b, "min": round(LINEAS[c][1] * d / total, 2),
                            "tipo": "viaje", "linea": c})

    # 4) Transbordos: mismo nombre en otra linea (y cerca), o a menos de RADIO_TRANSBORDO_M
    ids = list(nodos)
    for i, u in enumerate(ids):
        for v in ids[i + 1:]:
            nu, nv = nodos[u], nodos[v]
            if nu["linea"] == nv["linea"]:
                continue
            d = haversine((nu["lon"], nu["lat"]), (nv["lon"], nv["lat"]))
            mismo = norm(nu["nombre"]) == norm(nv["nombre"]) and d < RADIO_MISMO_NOMBRE_M
            if mismo or d < RADIO_TRANSBORDO_M:
                for x, y in ((u, v), (v, u)):  # espera = media frecuencia de la linea a la que se sube
                    aristas.append({"a": x, "b": y, "tipo": "transbordo", "metros": round(d),
                                    "min": round(CAMINATA_TRANSBORDO_MIN + LINEAS[nodos[y]["linea"]][2] / 2, 2)})

    red = {
        "fuente": "Metro de Medellin: capas Estaciones y Lineas Sistema Metro (CC BY-SA 4.0); "
                  "lamina Datos del Sistema (16/06/2021)",
        "accesibilidad": "Según el mapa oficial del Metro, todas las estaciones cuentan con al menos "
                         "un ingreso accesible.",
        "lineas": {c: {"modo": m, "min_recorrido": t, "frecuencia_pico_min": round(f, 2),
                       "capacidad_pas_hora_sentido": cap} for c, (m, t, f, cap) in LINEAS.items()},
        "nodos": list(nodos.values()),
        "aristas": aristas,
    }
    (OUT / "red.json").write_text(json.dumps(red, ensure_ascii=False, indent=1), encoding="utf-8")

    por_linea = Counter(n["linea"] for n in nodos.values())
    print("\nEstaciones por linea:", dict(sorted(por_linea.items())))
    print("Aristas de viaje:", sum(a["tipo"] == "viaje" for a in aristas),
          "| transbordos:", sum(a["tipo"] == "transbordo" for a in aristas) // 2)
    for a in avisos:
        print("AVISO:", a)

    # 5) Indice de presion: pasajeros que entran por hora / capacidad por hora y sentido
    if horas_path:
        horas = json.loads(Path(horas_path).read_text(encoding="utf-8"))
        presion = {}
        for nombre, por_td in horas.items():
            c = codigo_linea(nombre)
            if not c:
                continue
            cap = LINEAS[c][3]
            presion[c] = {td: {h: round(p / cap, 2) for h, p in serie.items()} for td, serie in por_td.items()}
        (OUT / "presion.json").write_text(json.dumps(presion, indent=1), encoding="utf-8")
        hab = {c: max(v["habil"].items(), key=lambda kv: kv[1]) for c, v in presion.items() if "habil" in v}
        print("\nPresion maxima en dia habil (pasajeros/hora entre capacidad/hora/sentido):")
        for c, (h, x) in sorted(hab.items(), key=lambda kv: -kv[1][1]):
            print(f"  Linea {c}: {x} a las {h}:00")


if __name__ == "__main__":
    if len(sys.argv) < 3:
        sys.exit(__doc__)
    main(*sys.argv[1:4])
