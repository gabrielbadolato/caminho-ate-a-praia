"""Baixa do Mapillary os postes de luz detectados em fotos de rua e por onde as fotos passaram.

Uso, dentro de tools/:  MAPILLARY_TOKEN='MLY|...' python3 mapillary.py
Precisa de:  pip install mapbox-vector-tile
Gera mapillary_area.csv, que o build.py lê se existir. Colunas: lat, lon, tipo, ano.
  tipo L = poste de luz detectado; tipo F = havia foto de rua perto desse ponto (grade de ~10 m).
As fotos servem para separar "rua fotografada sem poste detectado" de "rua nunca fotografada".

A chave é gratuita: mapillary.com/dashboard/developers. Ela não deve ir para o repositório.
Usa os blocos de mapa (tiles) no zoom 14; a busca por área da API voltava vazia em dez/2026.
"""
import csv, math, os, subprocess, sys, time, urllib.parse
import mapbox_vector_tile

S, W, N, E = -23.045, -43.530, -22.985, -43.420
Z = 14
TOKEN = os.environ.get("MAPILLARY_TOKEN") or sys.exit("defina MAPILLARY_TOKEN")
n = 2 ** Z

def tile_of(lat, lon):
    return (int((lon + 180) / 360 * n),
            int((1 - math.asinh(math.tan(math.radians(lat))) / math.pi) / 2 * n))

def lonlat(tx, ty, px, py, extent):
    # o decodificador devolve y crescendo para cima
    x = tx + px / extent
    y = ty + 1 - py / extent
    return x / n * 360 - 180, math.degrees(math.atan(math.sinh(math.pi * (1 - 2 * y / n))))

def get(layer, tx, ty):
    url = "https://tiles.mapillary.com/maps/vtp/%s/2/%d/%d/%d?access_token=%s" % (layer, Z, tx, ty, urllib.parse.quote(TOKEN))
    for attempt in range(4):
        r = subprocess.run(["curl", "-sS", "-m", "180", "--fail", url], capture_output=True)
        if r.returncode == 0:
            return mapbox_vector_tile.decode(r.stdout) if r.stdout else {}
        time.sleep(3 * (attempt + 1))
    sys.exit("Mapillary não respondeu para o bloco %d/%d: %s" % (tx, ty, r.stderr.decode()[:200].replace(TOKEN, "…")))

x0, y0 = tile_of(N, W)
x1, y1 = tile_of(S, E)
lights = {}
photos = {}      # célula de ~10 m -> ano da foto mais recente
for tx in range(x0, x1 + 1):
    for ty in range(y0, y1 + 1):
        d = get("mly_map_feature_point", tx, ty).get("point", {})
        for f in d.get("features", []):
            p = f["properties"]
            if p.get("value") != "object--street-light":
                continue
            lo, la = lonlat(tx, ty, *f["geometry"]["coordinates"], d.get("extent", 4096))
            if S <= la <= N and W <= lo <= E:
                lights[p["id"]] = (la, lo, time.gmtime(p.get("last_seen_at", 0) / 1000).tm_year)
        d = get("mly1_public", tx, ty).get("image", {})
        for f in d.get("features", []):
            lo, la = lonlat(tx, ty, *f["geometry"]["coordinates"], d.get("extent", 4096))
            if S <= la <= N and W <= lo <= E:
                k = (round(la / 0.00009), round(lo / 0.0001))
                yr = time.gmtime(f["properties"].get("captured_at", 0) / 1000).tm_year
                if yr > photos.get(k, 0):
                    photos[k] = yr
        print("bloco %d/%d: %d postes, %d pontos com foto" % (tx, ty, len(lights), len(photos)), flush=True)

with open("mapillary_area.csv", "w", newline="", encoding="utf-8") as f:
    w_ = csv.writer(f)
    w_.writerow(["lat", "lon", "tipo", "ano"])
    for la, lo, yr in lights.values():
        w_.writerow(["%.6f" % la, "%.6f" % lo, "L", yr])
    for (a, b), yr in photos.items():
        w_.writerow(["%.6f" % (a * 0.00009), "%.6f" % (b * 0.0001), "F", yr])
print("postes de luz:", len(lights), "| pontos com foto:", len(photos))
