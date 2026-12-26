"""Pedidos de reparo de iluminação pública feitos à Central 1746, somados por quadrado de 100 m.

Uso, dentro de tools/:  python3 chamados1746.py [coleta.zip ou nome da versão, ex. dados-2026-12-21]
Gera chamados1746_area.csv, que o build.py lê se existir.

A fonte é a tabela pública de chamados do 1746 da Prefeitura do Rio (data.rio). Aqui não se
consulta essa tabela direto: usa-se o pacote já somado que o projeto aberto Mapa 1746
(github.com/mapas-abertos/mapa-1746) publica a cada atualização. Ele traz só totais por
quadrado de 100 m, dia e tema; nenhum chamado individual.

Entram os temas de iluminação pública (lâmpada apagada é o pedido mais comum, mas o tema
inclui também lâmpada fraca, acesa de dia, poste danificado e outros).
Para cada quadrado da área saem:
  n12  = pedidos nos últimos 12 meses, sem os cancelados e os "não constatado"
  pend = pedidos dos últimos 180 dias ainda abertos ou encerrados sem atendimento
"""
import csv, datetime, io, json, math, os, subprocess, sys, zipfile

S, W, N, E = -23.045, -43.530, -22.985, -43.420
REPO = "mapas-abertos/mapa-1746"
TEMAS = ("Iluminação Pública", "Manutenção de iluminação pública")

def utm23s(e, n):
    """SIRGAS 2000 / UTM 23S -> (lat, lon)."""
    a = 6378137.0; f = 1 / 298.257222101; k0 = 0.9996; lon0 = math.radians(-45)
    e2 = f * (2 - f); ep2 = e2 / (1 - e2); x = e - 500000.0; y = n - 10000000.0
    mu = (y / k0) / (a * (1 - e2 / 4 - 3 * e2 ** 2 / 64 - 5 * e2 ** 3 / 256))
    e1 = (1 - math.sqrt(1 - e2)) / (1 + math.sqrt(1 - e2))
    p1 = (mu + (3 * e1 / 2 - 27 * e1 ** 3 / 32) * math.sin(2 * mu) + (21 * e1 ** 2 / 16 - 55 * e1 ** 4 / 32) * math.sin(4 * mu)
          + (151 * e1 ** 3 / 96) * math.sin(6 * mu) + (1097 * e1 ** 4 / 512) * math.sin(8 * mu))
    c1 = ep2 * math.cos(p1) ** 2; t1 = math.tan(p1) ** 2
    n1 = a / math.sqrt(1 - e2 * math.sin(p1) ** 2); r1 = a * (1 - e2) / (1 - e2 * math.sin(p1) ** 2) ** 1.5; d = x / (n1 * k0)
    lat = p1 - (n1 * math.tan(p1) / r1) * (d ** 2 / 2 - (5 + 3 * t1 + 10 * c1 - 4 * c1 ** 2 - 9 * ep2) * d ** 4 / 24
                                           + (61 + 90 * t1 + 298 * c1 + 45 * t1 ** 2 - 252 * ep2 - 3 * c1 ** 2) * d ** 6 / 720)
    lon = lon0 + (d - (1 + 2 * t1 + c1) * d ** 3 / 6 + (5 - 2 * c1 + 28 * t1 - 3 * c1 ** 2 + 8 * ep2 + 24 * t1 ** 2) * d ** 5 / 120) / math.cos(p1)
    return math.degrees(lat), math.degrees(lon)

def baixar(tag):
    if not tag:
        r = subprocess.run(["curl", "-sS", "-m", "60", "https://api.github.com/repos/%s/releases?per_page=40" % REPO], capture_output=True, text=True)
        try:
            tag = next(x["tag_name"] for x in json.loads(r.stdout) if x["tag_name"].startswith("dados-"))
        except Exception:
            sys.exit("Não consegui descobrir a versão de dados mais recente. Passe o nome dela, por exemplo: dados-2026-12-21")
    dest = "coleta_%s.zip" % tag
    if not os.path.exists(dest):
        subprocess.run(["curl", "-sSL", "--fail", "-m", "600", "-o", dest,
                        "https://github.com/%s/releases/download/%s/coleta.zip" % (REPO, tag)], check=True)
    return dest

arg = sys.argv[1] if len(sys.argv) > 1 else ""
z = zipfile.ZipFile(arg if arg.endswith(".zip") else baixar(arg))
ler = lambda nome: json.load(io.TextIOWrapper(z.open(nome), encoding="utf-8"))
ix = ler("filtros/indice.json")
quad = [tuple(map(int, q.split("_"))) for q in ix["quadrados"]]
area = {}
for i, (e, n) in enumerate(quad):
    la, lo = utm23s(e + 50, n + 50)
    if S <= la <= N and W <= lo <= E:
        area[i] = (la, lo)
temas = {i for i, t in enumerate(ix["temas"]) if t in TEMAS}
# estado = [status, situação, tipo de situação]
fora = {i for i, s in enumerate(ix["estados"]) if s[2] == "Não constatado" or s[0] == "Cancelado"}
sem_conserto = {i for i, s in enumerate(ix["estados"]) if s[1] == "Não Encerrado" or s[2] == "Não atendido"} - fora
ultimo = datetime.date.fromisoformat(ix["ultimo_dia"])
n12 = dict.fromkeys(area, 0); pend = dict.fromkeys(area, 0)
for mes in ix["meses"][-14:]:
    d = ler("filtros/%s.json" % mes); q = 0; ano, m = map(int, mes.split("-"))
    for k in range(len(d["q"])):
        q += d["q"][k]
        if q not in area or d["t"][k] not in temas or d["e"][k] in fora:
            continue
        idade = (ultimo - datetime.date(ano, m, d["d"][k])).days
        if idade < 365:
            n12[q] += d["n"][k]
        if idade < 180 and d["e"][k] in sem_conserto:
            pend[q] += d["n"][k]
with open("chamados1746_area.csv", "w", newline="", encoding="utf-8") as f:
    w = csv.writer(f)
    w.writerow(["lat", "lon", "n12", "pend", "ultimo_dia"])
    for i, (la, lo) in area.items():
        if n12[i] or pend[i]:
            w.writerow(["%.6f" % la, "%.6f" % lo, n12[i], pend[i], ix["ultimo_dia"]])
print("até %s | quadrados na área: %d | com pedido: %d | pedidos em 12 meses: %d | sem conserto em 180 dias: %d"
      % (ix["ultimo_dia"], len(area), sum(1 for i in area if n12[i]), sum(n12.values()), sum(pend.values())))
