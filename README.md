# Olho na Rua

Site: https://gabrielbadolato.github.io/olho-na-rua/

Planejador de caminhada a pé até a praia no Recreio dos Bandeirantes (Rio de Janeiro). Em vez do caminho mais curto, ele procura o caminho menos exposto para o horário em que você vai sair, e calcula ida e volta separadas.

É um site estático: abre no navegador do celular, pode ser instalado na tela inicial e funciona sem sinal depois da primeira visita.

## O que ele faz

- Dá uma nota de exposição de 0 a 100 para cada trecho de rua, que muda com a hora e o dia.
- Traça a rota de ida e a de volta (a volta considera o tempo de caminhada mais o tempo na praia).
- Mostra, numa faixa de 24 barras, como fica a exposição da melhor rota para cada hora de saída.
- Usa o GPS do aparelho para marcar o ponto de saída e mostrar onde você está.
- Mostra os tiroteios registrados pelo Fogo Cruzado na área nos últimos 12 meses e quantos ficam perto da rota, e sobe a nota das ruas em volta deles. O app traz uma cópia desses registros; quem tem uma conta gratuita de lá pode atualizar pelo próprio app.
- Deixa você marcar trechos como "evitar sempre", "evitar à noite" ou "confio". Essas marcações pesam mais que a estimativa.

## Como a nota é calculada

A nota junta quatro coisas:

| Parte | O que olha |
|---|---|
| Deserto | quanta gente mora no trecho, comércio aberto naquela hora, prédios com portaria, movimento esperado para o tipo de via, beira de mato, terreno baldio, obra ou canal |
| Escuro | só conta depois do pôr do sol (calculado para a data); usa a iluminação mapeada quando existe, depois os postes de luz vistos em fotos de rua, e sem foto estima pelo tipo de via; quarteirão com muitos pedidos de reparo de iluminação no 1746, ou com pedido sem conserto, conta como mais escuro |
| Moto | rua aberta a veículos e com pouca gente por perto |
| Emboscada | passarela, túnel, escadaria, trilha |

Por cima dessas quatro partes entram os tiroteios: cada registro do Fogo Cruzado nos últimos 12 meses sobe a nota dos trechos a até uns 300 m, com mais força até 80 m, quando é recente e quando houve vítima. Vários no mesmo lugar somam. O peso pode ser mudado ou zerado em Ajustes.

A rota troca distância por exposição: aceita andar mais para passar por trechos de nota menor. Os pesos ficam no começo do `app.js`.

## Limites

- **A nota não é estatística de assalto.** Não existe dado público de assalto rua a rua no Rio. A nota é uma estimativa feita a partir das características da rua. O único registro real de ocorrência que entra nela são os tiroteios do Fogo Cruzado, que têm local aproximado e não cobrem assaltos.
- Os registros do Fogo Cruzado embutidos são uma cópia de uma data, baixada da página pública de busca deles. O ponto de cada registro é aproximado: sem endereço exato, ele cai num ponto central do bairro ou da comunidade.
- A atualização com conta do Fogo Cruzado foi testada com um serviço simulado que devolve respostas no formato real deles, não com uma conta real.
- As moradias e os estabelecimentos vêm do Censo 2022. Ele não diz horário de funcionamento, e o que abriu ou fechou depois não aparece.
- Há dado de iluminação em cerca de 48% das vias (mapeamento ou postes detectados em fotos de rua). No resto ela é estimada pelo tipo de via. Poste detectado em foto não garante lâmpada acesa, e boa parte das fotos é de 2024 ou antes.
- Os pedidos de reparo de iluminação do 1746 são uma cópia de uma data e cobrem toda a iluminação pública, não só lâmpada apagada. Vêm somados por quadrado de 100 m, então valem para o quarteirão, não para um poste.
- A rota sai menos exposta, não segura. O app ajuda a decidir, não garante nada.

## Privacidade

O ponto de saída, as marcações e a posição do GPS ficam só no navegador do aparelho (`localStorage`). Nada disso é enviado para servidor nenhum. O site carrega a biblioteca de mapa e as fontes de CDNs públicas (cdnjs e Google Fonts).

A única exceção é opcional: se você atualizar os tiroteios com a sua conta do Fogo Cruzado, o aparelho envia o e-mail e a senha direto para o serviço deles e pede os registros da cidade inteira dos últimos 12 meses, sem informar a sua posição nem a sua rota. A senha não é guardada. Ficam no aparelho só os registros que caem na área do mapa.

## Arquivos

- `index.html`, `app.js`: a página e a lógica (nota, rota, mapa).
- `data.json`: as ruas já recortadas em trechos, com o entorno de cada um calculado. Do Censo entram só contagens por trecho (quantas moradias, quantos estabelecimentos), nenhum endereço.
- `sw.js`, `manifest.webmanifest`, ícones: instalação e uso offline.
- `tools/`: os scripts que geram o `data.json`.

## Atualizar os dados do mapa

Precisa de Python 3 com `shapely`. Dentro de `tools/`:

```
mkdir -p osm
python3 fetch.py    # baixa a área do OpenStreetMap em blocos
python3 parse.py    # junta tudo em osm.pkl
python3 cnefe.py    # baixa o cadastro de endereços do Censo 2022 (uns 95 MB) e recorta a área
python3 mapillary.py  # baixa os postes de luz detectados pelo Mapillary (precisa de chave, veja abaixo)
python3 chamados1746.py  # baixa os pedidos de reparo de iluminação do 1746, já somados por quadrado
python3 build.py    # gera ../data.json
```

Para renovar os tiroteios, abra no navegador a [página de busca do Fogo Cruzado](https://api.fogocruzado.org.br/search), escolha estado e cidade do Rio de Janeiro, os últimos 12 meses e o tipo "Completo", toque em "CSV detalhado" e salve o arquivo como `tools/fogocruzado_cidade.csv` antes de rodar o `build.py`. O `build.py` guarda só os registros da área do mapa. Esse passo é manual: a página recusa navegador automático.

Os passos `cnefe.py`, `mapillary.py` e `chamados1746.py` são opcionais: sem eles o `build.py` usa só o OpenStreetMap.

O `mapillary.py` precisa de `pip install mapbox-vector-tile` e de uma chave gratuita, criada em mapillary.com/dashboard/developers e passada pela variável `MAPILLARY_TOKEN`. A chave não deve ser gravada no repositório.

Para outra área, mude os limites (`W, E, S, N`) no começo de `fetch.py`, `cnefe.py`, `mapillary.py`, `chamados1746.py` e `build.py`. Fora do município do Rio, troque também o endereço do arquivo no `cnefe.py`.

## Créditos

Dados de ruas: © colaboradores do OpenStreetMap, sob a licença ODbL. Moradias e estabelecimentos: IBGE, Cadastro Nacional de Endereços para Fins Estatísticos (CNEFE), Censo Demográfico 2022. Postes de luz: © Mapillary, detectados em fotos de rua. Pedidos de reparo de iluminação: Central 1746, Prefeitura do Rio (data.rio), somados por quadrado pelo projeto aberto [Mapa 1746](https://github.com/mapas-abertos/mapa-1746). Tiroteios: Instituto Fogo Cruzado, buscados pelo aparelho de quem usa (não ficam no repositório). Mapa desenhado com Leaflet.
