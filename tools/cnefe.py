"""Recorta o cadastro de endereços do Censo 2022 (CNEFE, IBGE) para a área do mapa.

Uso, dentro de tools/:  python3 cnefe.py [caminho do zip]
Sem argumento, baixa o arquivo do município do Rio de Janeiro (uns 95 MB) do site do IBGE.
Gera cnefe_area.csv, que o build.py lê se existir.
"""
import csv, io, os, subprocess, sys, zipfile

URL = ("https://ftp.ibge.gov.br/Cadastro_Nacional_de_Enderecos_para_Fins_Estatisticos/"
       "Censo_Demografico_2022/Arquivos_CNEFE/CSV/Municipio/33_RJ/3304557_RIO_DE_JANEIRO.zip")
S, W, N, E = -23.045, -43.530, -22.985, -43.420

src = sys.argv[1] if len(sys.argv) > 1 else "cnefe_rio.zip"
if not os.path.exists(src):
    subprocess.run(["curl", "-sS", "-m", "900", "-o", src, URL], check=True)

z = zipfile.ZipFile(src)
kept = 0
with z.open(z.infolist()[0]) as f, open("cnefe_area.csv", "w", newline="", encoding="utf-8") as out:
    r = csv.reader(io.TextIOWrapper(f, encoding="utf-8", errors="replace"), delimiter=";")
    hdr = next(r)
    ix = {k: i for i, k in enumerate(hdr)}
    w = csv.writer(out)
    w.writerow(["lat", "lon", "nivel", "especie", "desc", "logradouro", "numero"])
    for row in r:
        try:
            la = float(row[ix["LATITUDE"]]); lo = float(row[ix["LONGITUDE"]])
        except ValueError:
            continue
        if not (S <= la <= N and W <= lo <= E):
            continue
        if row[ix["NV_GEO_COORD"]] not in ("1", "2", "3", "4"):   # só coordenada de endereço ou de face de quadra
            continue
        w.writerow(["%.6f" % la, "%.6f" % lo, row[ix["NV_GEO_COORD"]], row[ix["COD_ESPECIE"]],
                    row[ix["DSC_ESTABELECIMENTO"]].strip().upper(),
                    (row[ix["NOM_TIPO_SEGLOGR"]] + " " + row[ix["NOM_SEGLOGR"]]).strip().upper(), row[ix["NUM_ENDERECO"]].strip()])
        kept += 1
print("endereços na área:", kept)
