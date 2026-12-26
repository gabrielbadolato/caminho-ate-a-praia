"""Baixa do Mapillary os objetos detectados em fotos de rua na área do mapa (postes de luz e os demais).

Uso, dentro de tools/:  MAPILLARY_TOKEN='MLY|...' python3 mapillary.py
Gera mapillary_area.csv. Ainda não testado com uma chave real, e o build.py ainda não usa esse arquivo.

A chave é gratuita: mapillary.com/dashboard/developers. Ela não deve ir para o repositório.
Os demais objetos servem para saber por onde as fotos passaram: rua fotografada e sem
poste detectado é diferente de rua nunca fotografada.
"""
import csv, json, os, subprocess, sys, time, urllib.parse

S, W, N, E = -23.045, -43.530, -22.985, -43.420
STEP = 0.005            # lado da célula de consulta, em graus
LIMIT = 5000            # máximo de resultados por consulta; se bater, a célula é dividida
TOKEN = os.environ.get("MAPILLARY_TOKEN", "MLY|0|0")   # valor de enfeite quando a chave é posta pelo ambiente

def fetch(w, s, e, n):
    q = urllib.parse.urlencode({"fields": "id,object_value,geometry,last_seen_at",
                                "bbox": "%.6f,%.6f,%.6f,%.6f" % (w, s, e, n), "limit": LIMIT})
    for attempt in range(4):
        r = subprocess.run(["curl", "-sS", "-m", "90", "-H", "Authorization: Bearer " + TOKEN,
                            "https://graph.mapillary.com/map_features?" + q], capture_output=True, text=True)
        try:
            d = json.loads(r.stdout)
        except ValueError:
            d = {"error": {"message": (r.stderr or r.stdout)[:200]}}
        if "data" in d:
            return d["data"]
        msg = d["error"].get("message", "")
        if d["error"].get("code") == 190 or "no rule allows" in msg:
            sys.exit("Mapillary recusou a chave ou o acesso: " + msg)
        time.sleep(3 * (attempt + 1))
    sys.exit("Mapillary não respondeu: " + msg)

def cell(w, s, e, n, out, depth=0):
    data = fetch(w, s, e, n)
    if len(data) >= LIMIT and depth < 4:
        mx, my = (w + e) / 2, (s + n) / 2
        for bb in ((w, s, mx, my), (mx, s, e, my), (w, my, mx, n), (mx, my, e, n)):
            cell(*bb, out, depth + 1)
        return
    for f in data:
        lo, la = f["geometry"]["coordinates"]
        out[f["id"]] = (la, lo, f["object_value"], f.get("last_seen_at", "")[:10])

out = {}
y = S
while y < N - 1e-9:
    x = W
    while x < E - 1e-9:
        cell(x, y, min(x + STEP, E), min(y + STEP, N), out)
        x += STEP
    y += STEP
    print("faixa até %.3f: %d objetos" % (y, len(out)), flush=True)

with open("mapillary_area.csv", "w", newline="", encoding="utf-8") as f:
    w_ = csv.writer(f)
    w_.writerow(["lat", "lon", "valor", "visto_em"])
    for la, lo, v, t in out.values():
        w_.writerow(["%.6f" % la, "%.6f" % lo, v, t])
print("total:", len(out), "| postes de luz:", sum(1 for v in out.values() if v[2] == "object--street-light"))
