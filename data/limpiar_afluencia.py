"""
Metro sin Barreras - limpieza reproducible de afluencia del Metro de Medellin.

Uso:
    pip install pandas openpyxl xlrd
    python limpiar_afluencia.py raw/Afluencia_2024.xlsx raw/Afluencia_2025.xlsx raw/Afluencia_2026.xlsx

Entrada: los Excel de "Afluencia Metro <año>" (formato ancho: DIA, LINEA DE SERVICIO,
columnas por hora 4:00..23:00, TOTAL GENERAL).
Salida (carpeta out/):
    afluencia_larga.csv      una fila por dia-linea-hora (dato limpio)
    perfil.json              diccionario de columnas, nulos, rango de fechas, lineas
    horas_por_linea.json     promedio de pasajeros por linea x tipo de dia x hora
    recomendaciones.json     3 horas mas tranquilas y hora pico por linea y tipo de dia
    hallazgos.json           cifras clave para el pitch (todas calculadas del dato)
"""
import json
import re
import sys
import unicodedata
from pathlib import Path

import pandas as pd

OUT = Path("out")


def norm(s: str) -> str:
    s = unicodedata.normalize("NFKD", str(s)).encode("ascii", "ignore").decode()
    return re.sub(r"\s+", " ", s).strip().upper()


def hora_de_columna(col) -> int | None:
    """'4:00', '04:00 - 04:59', 4, datetime.time(4,0) -> 4"""
    if hasattr(col, "hour"):
        return col.hour
    m = re.match(r"^\s*(\d{1,2})(?::\d{2})?", str(col))
    if m and 0 <= int(m.group(1)) <= 23:
        return int(m.group(1))
    return None


def encontrar_encabezado(path: Path) -> pd.DataFrame:
    """Busca la fila con 'Dia' y 'Linea'. Las horas pueden venir en esa fila o en la
    siguiente (encabezado de dos filas: 'Hora de operacion' arriba, 04:00:00.. abajo)."""
    crudo = pd.read_excel(path, header=None)  # primera hoja, sin importar su nombre
    for i in range(min(30, len(crudo))):
        fila = [norm(x) for x in crudo.iloc[i].tolist()]
        if any(x in ("DIA", "FECHA") for x in fila) and any("LINEA" in x for x in fila):
            nombres = list(crudo.iloc[i])
            inicio = i + 1
            sig = crudo.iloc[i + 1].tolist() if i + 1 < len(crudo) else []
            if sum(hora_de_columna(v) is not None for v in sig if pd.notna(v)) >= 5:
                nombres = [s if pd.notna(s) else n for n, s in zip(nombres, sig)]
                inicio = i + 2
            df = crudo.iloc[inicio:].reset_index(drop=True)
            df.columns = [str(n) if pd.notna(n) else f"col{j}" for j, n in enumerate(nombres)]
            return df
    raise ValueError(f"No encontre la fila de encabezados en {path}")


def cargar(path: Path) -> pd.DataFrame:
    df = encontrar_encabezado(path)
    cols = {c: norm(c) for c in df.columns}
    col_dia = next(c for c, n in cols.items() if n in ("DIA", "FECHA"))
    col_linea = next(c for c, n in cols.items() if "LINEA" in n)
    cols_hora = {c: hora_de_columna(c) for c in df.columns
                 if c not in (col_dia, col_linea) and "TOTAL" not in norm(c)}
    cols_hora = {c: h for c, h in cols_hora.items() if h is not None}
    if not cols_hora:
        raise ValueError(f"{path}: no encontre columnas de hora. Columnas: {list(df.columns)}")

    df = df[[col_dia, col_linea, *cols_hora]].rename(columns={col_dia: "dia", col_linea: "linea"})
    df["dia"] = df["dia"].ffill().infer_objects()  # celdas combinadas en Excel
    df = df.dropna(subset=["linea"])
    df = df[~df["linea"].astype(str).map(norm).str.contains("TOTAL")]  # quita subtotales

    largo = df.melt(id_vars=["dia", "linea"], var_name="col", value_name="pasajeros")
    largo["hora"] = largo["col"].map(cols_hora)
    largo["fecha"] = largo["dia"].map(a_fecha)
    largo["linea"] = largo["linea"].astype(str).map(norm)
    largo["pasajeros"] = pd.to_numeric(largo["pasajeros"], errors="coerce")
    largo["archivo"] = path.name
    # Regla: el anio del nombre del archivo manda. Fechas de otro anio se corrigen y se cuentan
    # (ej. Afluencia_2023.xlsx trae 'LINEA B 01/01/2024', error de digitacion).
    m = re.search(r"(20\d{2})", path.name)
    largo["fecha_corregida"] = False
    if m:
        anio = int(m.group(1))
        malas = largo["fecha"].notna() & (largo["fecha"].dt.year != anio)
        if malas.sum() > 0.05 * len(largo):
            raise ValueError(f"{path.name}: {malas.sum()} valores con anio distinto a {anio}; "
                             f"no parece digitacion, revisar formato de fecha. Ej: "
                             f"{largo.loc[malas, 'dia'].head(3).tolist()}")
        if malas.any():
            print(f"[{path.name}] {malas.sum() // max(1, len(cols_hora))} filas con anio distinto "
                  f"a {anio}; se corrige el anio: "
                  f"{sorted(largo.loc[malas, 'fecha'].dt.strftime('%d/%m/%Y').unique())[:5]}")
            largo.loc[malas, "fecha"] = largo.loc[malas, "fecha"].map(
                lambda f: f.replace(year=anio) if not (f.month == 2 and f.day == 29) else pd.NaT)
            largo.loc[malas, "fecha_corregida"] = True
    return largo[["fecha", "linea", "hora", "pasajeros", "archivo"]]


def a_fecha(v):
    """Texto '01/01/2023', datetime de Excel o numero de serie de Excel (44197 = 01/01/2021)."""
    if pd.isna(v):
        return pd.NaT
    if isinstance(v, (int, float)) or re.fullmatch(r"\d{5}(\.0+)?", str(v).strip()):
        return pd.Timestamp("1899-12-30") + pd.Timedelta(days=int(float(v)))
    return pd.to_datetime(v, errors="coerce", dayfirst=True)


def tipo_dia(f: pd.Timestamp) -> str:
    # Nota: no distingue festivos; se documenta como limitacion en el README.
    return {5: "sabado", 6: "domingo"}.get(f.dayofweek, "habil")


def main(paths: list[str]) -> None:
    OUT.mkdir(exist_ok=True)
    df = pd.concat([cargar(Path(p)) for p in paths], ignore_index=True)

    n0 = len(df)
    sin_fecha = int(df["fecha"].isna().sum())
    df = df.dropna(subset=["fecha"])
    nulos = int(df["pasajeros"].isna().sum())
    negativos = int((df["pasajeros"] < 0).sum())
    df = df[df["pasajeros"].notna() & (df["pasajeros"] >= 0)]
    df = df.drop_duplicates(subset=["fecha", "linea", "hora"], keep="last")
    df["tipo_dia"] = df["fecha"].map(tipo_dia)
    df["anio"] = df["fecha"].dt.year
    df.sort_values(["fecha", "linea", "hora"]).to_csv(OUT / "afluencia_larga.csv", index=False)

    perfil = {
        "filas_crudas": n0,
        "filas_limpias": len(df),
        "descartadas_sin_fecha": sin_fecha,
        "descartadas_pasajeros_nulos": nulos,
        "descartadas_negativos": negativos,
        "fecha_min": str(df["fecha"].min().date()),
        "fecha_max": str(df["fecha"].max().date()),  # = fecha de corte para el README
        "lineas": sorted(df["linea"].unique().tolist()),
        "horas": sorted(int(h) for h in df["hora"].unique()),
        "columnas": {
            "fecha": "dia de operacion",
            "linea": "linea de servicio (normalizada a mayusculas sin tildes)",
            "hora": "inicio de la franja horaria (4 = 4:00-4:59)",
            "pasajeros": "viajeros que acuden al sistema en esa franja",
            "tipo_dia": "habil / sabado / domingo (sin festivos)",
        },
    }

    # Perfil horario: usa el ultimo anio completo + el actual para reflejar la operacion reciente
    reciente = df[df["anio"] >= df["anio"].max() - 1]
    prom = (reciente.groupby(["linea", "tipo_dia", "hora"])["pasajeros"]
            .mean().round(0).reset_index())
    horas = {}
    for (linea, td), g in prom.groupby(["linea", "tipo_dia"]):
        horas.setdefault(linea, {})[td] = {int(h): int(p) for h, p in zip(g["hora"], g["pasajeros"])}

    # Recomendaciones: hora pico en 6:00-20:00; horas tranquilas en la franja valle 9:00-16:00
    recs, hallazgos = {}, []
    for linea, por_td in horas.items():
        recs[linea] = {}
        for td, serie in por_td.items():
            utiles = {h: p for h, p in serie.items() if 6 <= h <= 20}
            if not utiles:
                continue
            pico_h = max(utiles, key=utiles.get)
            valle = {h: p for h, p in utiles.items() if 9 <= h <= 16} or utiles
            tranquilas = sorted(valle, key=valle.get)[:3]
            recs[linea][td] = {
                "hora_pico": pico_h,
                "pasajeros_pico": utiles[pico_h],
                "horas_tranquilas": sorted(tranquilas),
                "reduccion_vs_pico_pct": round(100 * (1 - utiles[tranquilas[0]] / utiles[pico_h]), 1)
                if utiles[pico_h] else None,
            }
            if td == "habil":
                hallazgos.append({
                    "linea": linea,
                    "frase": (f"En dia habil, la {linea.title()} lleva "
                              f"{recs[linea][td]['reduccion_vs_pico_pct']}% menos pasajeros a las "
                              f"{tranquilas[0]}:00 que en su hora pico ({pico_h}:00)."),
                })

    # Cifra global: participacion de la hora pico en el dia habil del sistema
    sis = reciente[reciente["tipo_dia"] == "habil"].groupby("hora")["pasajeros"].mean()
    if len(sis):
        h = int(sis.idxmax())
        hallazgos.insert(0, {
            "linea": "SISTEMA",
            "frase": f"La hora mas cargada del sistema en dia habil es {h}:00, con "
                     f"{round(100 * sis.max() / sis.sum(), 1)}% de los viajeros del dia.",
        })

    for nombre, obj in [("perfil", perfil), ("horas_por_linea", horas),
                        ("recomendaciones", recs), ("hallazgos", hallazgos)]:
        (OUT / f"{nombre}.json").write_text(json.dumps(obj, ensure_ascii=False, indent=2))
    print(json.dumps(perfil, ensure_ascii=False, indent=2))
    print("\n".join(h["frase"] for h in hallazgos))


if __name__ == "__main__":
    if len(sys.argv) < 2:
        sys.exit(__doc__)
    main(sys.argv[1:])
