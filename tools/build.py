import pickle, math, json, collections, sys
from shapely.geometry import LineString, Point, Polygon, MultiPolygon
from shapely.ops import unary_union, linemerge, polygonize
from shapely.strtree import STRtree
from shapely import prepared

nodes,ways,rels=pickle.load(open('osm.pkl','rb'))
S,W,N,E=-23.045,-43.530,-22.985,-43.420
LAT0=(S+N)/2
KX=math.cos(math.radians(LAT0))*111320.0; KY=110540.0
def xy(lat,lon): return ((lon-W)*KX,(lat-S)*KY)
def ll(x,y): return (S+y/KY, W+x/KX)
def q(lat,lon): return (round((lon-W)*1e5), round((lat-S)*1e5))   # int 1e-5 deg
def way_xy(nd): return [xy(*nodes[n][:2]) for n in nd if n in nodes]

CLS={'trunk':0,'trunk_link':0,'primary':0,'primary_link':0,'secondary':1,'secondary_link':1,'tertiary':2,'tertiary_link':2,
     'residential':3,'unclassified':3,'living_street':4,'service':5,'pedestrian':6,'footway':7,'cycleway':8,'path':9,'track':10,'steps':11}
def walkable(t):
    h=t.get('highway')
    if h not in CLS: return False
    if t.get('area')=='yes': return False
    foot=t.get('foot'); acc=t.get('access')
    if foot=='no': return False
    if acc in('private','no','customers','delivery') and foot not in('yes','designated','permissive'): return False
    if h=='service' and t.get('service') in('driveway','parking_aisle','drive-through','emergency_access'): return False
    if t.get('motorroad')=='yes': return False
    if t.get('indoor')=='yes': return False
    return True

W_ways={wid:(nd,t) for wid,(nd,t) in ways.items() if walkable(t) and sum(1 for n in nd if n in nodes)>=2}
use=collections.Counter()
for nd,t in W_ways.values():
    nd=[n for n in nd if n in nodes]
    for i,n in enumerate(nd):
        use[n]+=1
        if i==0 or i==len(nd)-1: use[n]+=1   # ends always break
# ---------- pieces
MAXP=95.0; INTERP=75.0
gn={}       # graph node key -> idx
gnodes=[]   # (lat,lon)
def gnode(key,lat,lon):
    if key not in gn:
        gn[key]=len(gnodes); gnodes.append((lat,lon))
    return gn[key]
pieces=[]   # dict
syn=0
for wid,(nd,t) in W_ways.items():
    nd=[n for n in nd if n in nodes]
    # densify into list of (key,lat,lon,isbreak)
    pts=[]
    for i,n in enumerate(nd):
        la,lo=nodes[n][:2]
        if pts:
            pk,pla,plo,_=pts[-1]
            x0,y0=xy(pla,plo); x1,y1=xy(la,lo); d=math.hypot(x1-x0,y1-y0)
            if d>MAXP+15:
                k=int(math.ceil(d/INTERP))
                for j in range(1,k):
                    f=j/k; syn+=1
                    pts.append((('s',wid,i,j),pla+(la-pla)*f,plo+(lo-plo)*f,True))
        pts.append((n,la,lo,use[n]>1))
    # split
    cur=[pts[0]]; acc=0.0
    for i in range(1,len(pts)):
        x0,y0=xy(cur[-1][1],cur[-1][2]); x1,y1=xy(pts[i][1],pts[i][2]); d=math.hypot(x1-x0,y1-y0)
        acc+=d; cur.append(pts[i])
        last=(i==len(pts)-1)
        if pts[i][3] or last or acc>=MAXP:
            if acc>0.5:
                pieces.append(dict(wid=wid,pts=cur,len=acc,t=t))
            cur=[pts[i]]; acc=0.0
print('ways',len(W_ways),'pieces',len(pieces),'synthetic',syn)
for p in pieces:
    a=p['pts'][0]; b=p['pts'][-1]
    p['a']=gnode(a[0],a[1],a[2]); p['b']=gnode(b[0],b[1],b[2])
# ---------- main component
par=list(range(len(gnodes)))
def find(x):
    while par[x]!=x:
        par[x]=par[par[x]]; x=par[x]
    return x
for p in pieces:
    ra,rb=find(p['a']),find(p['b'])
    if ra!=rb: par[ra]=rb
cnt=collections.Counter(find(i) for i in range(len(gnodes)))
main=cnt.most_common(1)[0][0]
tot=sum(p['len'] for p in pieces)
pieces=[p for p in pieces if find(p['a'])==main and p['a']!=p['b']]
print('kept pieces',len(pieces),'len km',sum(p['len'] for p in pieces)/1000,'of',tot/1000, 'components',len(cnt))
# reindex nodes
remap={}; gn2=[]
for p in pieces:
    for k in('a','b'):
        if p[k] not in remap: remap[p[k]]=len(gn2); gn2.append(gnodes[p[k]])
        p[k]=remap[p[k]]
gnodes=gn2
print('graph nodes',len(gnodes))

# ---------- context geometry
def poly_from_way(nd):
    pts=way_xy(nd)
    if len(pts)>=4 and nd[0]==nd[-1]:
        try:
            pg=Polygon(pts)
            if not pg.is_valid: pg=pg.buffer(0)
            return pg if not pg.is_empty else None
        except Exception: return None
    return None
def poly_from_rel(members):
    outer=[];inner=[]
    for typ,ref,role in members:
        if typ=='way' and ref in ways:
            pts=way_xy(ways[ref][0])
            if len(pts)>=2: (inner if role=='inner' else outer).append(LineString(pts))
    try:
        po=unary_union(list(polygonize(unary_union(outer)))) if outer else None
        if po is None or po.is_empty: return None
        if inner:
            pi=unary_union(list(polygonize(unary_union(inner))))
            if not pi.is_empty: po=po.difference(pi)
        return po.buffer(0)
    except Exception as e:
        return None
def collect(pred):
    out=[]
    for wid,(nd,t) in ways.items():
        if pred(t):
            pg=poly_from_way(nd)
            if pg is not None: out.append(pg)
    for rid,(m,t) in rels.items():
        if pred(t) and t.get('type')=='multipolygon':
            pg=poly_from_rel(m)
            if pg is not None: out.append(pg)
    return out
beach=collect(lambda t:t.get('natural')=='beach')
water=collect(lambda t:t.get('natural')=='water' or t.get('waterway')=='riverbank' or t.get('landuse')=='basin')
wild=collect(lambda t:t.get('natural') in('wood','scrub','grassland','wetland','heath','bare_rock','sand') or t.get('landuse') in('forest','meadow','greenfield','brownfield','construction','farmland','quarry','landfill') or t.get('leisure')=='nature_reserve')
park=collect(lambda t:t.get('leisure') in('park','garden','playground') and t.get('natural') is None and t.get('landuse')!='forest')
canals=[LineString(way_xy(nd)) for nd,t in ways.values() if t.get('waterway') in('canal','drain','stream','river','ditch') and t.get('tunnel') is None and len(way_xy(nd))>=2]
print('beach',len(beach),'water',len(water),'wild',len(wild),'park',len(park),'canals',len(canals))
beach_u=unary_union(beach); water_u=unary_union(water); wild_u=unary_union(wild); park_u=unary_union(park)
wild_u=wild_u.difference(beach_u.buffer(5))
canal_u=unary_union(canals) if canals else None
wild_b=prepared.prep(wild_u.buffer(28)); wild_buf=wild_u.buffer(28)
wat_geom=unary_union([water_u.boundary.buffer(25)]+([canal_u.buffer(22)] if canal_u is not None else []))
park_buf=park_u.buffer(15)
beach_buf=beach_u.buffer(95)
beach_near=beach_u.buffer(45)

# sea polygon from coastline chain
cl=[LineString(way_xy(nd)) for nd,t in ways.values() if t.get('natural')=='coastline']
merged=linemerge(unary_union(cl))
chains=list(merged.geoms) if merged.geom_type=='MultiLineString' else [merged]
chains.sort(key=lambda g:-g.length)
sea=[]
mainc=chains[0]; c=list(mainc.coords)
if c[0][0]>c[-1][0]: c=c[::-1]
ys=-3000
sea_poly=Polygon(c+[(c[-1][0],ys),(c[0][0],ys)]).buffer(0)
print('coast chains',len(chains),[round(g.length) for g in chains[:5]],'sea valid',sea_poly.is_valid, sea_poly.area/1e6)

# ---------- POIs
def poi_cat(t):
    a=t.get('amenity'); s=t.get('shop'); oh=t.get('opening_hours','')
    cat=None; w=1.0
    if s and s not in('vacant','no'):
        cat='shop'; w={'supermarket':3,'mall':4,'convenience':1.5,'bakery':1.5,'department_store':3}.get(s,1.0)
    elif a in('restaurant','fast_food','cafe','bar','pub','ice_cream','food_court','biergarten'): cat='food'
    elif a in('fuel',): cat='c24'
    elif a in('hospital',): cat='c24'; w=2
    elif a in('police','fire_station'): cat='pol'; w=2
    elif a in('pharmacy','bank','post_office','clinic','doctors','dentist','veterinary','marketplace','childcare'): cat='shop'
    elif a in('school','kindergarten','college','university'): cat='sch'
    elif t.get('tourism') in('hotel','hostel','guest_house','motel'): cat='c24'
    elif t.get('leisure') in('fitness_centre','sports_centre'): cat='gym'
    elif t.get('office'): cat='shop'; w=0.5
    elif t.get('emergency')=='lifeguard': cat='life'
    if cat in('shop','food','gym') and oh.replace(' ','') in('24/7','Mo-Su00:00-24:00'): cat='c24'
    return cat,w
pois=[]
for nid,(la,lo,t) in nodes.items():
    if not t: continue
    cat,w=poi_cat(t)
    if cat: pois.append((la,lo,cat,w,t.get('name')))
for wid,(nd,t) in ways.items():
    if 'highway' in t: continue
    cat,w=poi_cat(t)
    if cat:
        pts=[nodes[n][:2] for n in nd if n in nodes]
        if pts:
            la=sum(p[0] for p in pts)/len(pts); lo=sum(p[1] for p in pts)/len(pts)
            pois.append((la,lo,cat,w,t.get('name')))
# dedupe same name within 30m
seen=set(); P=[]
for la,lo,cat,w,name in pois:
    k=(round(la,4),round(lo,4),cat,name)
    if k in seen: continue
    seen.add(k); P.append((la,lo,cat,w,name))
pois=[p for p in P if S<=p[0]<=N and W<=p[1]<=E]
print('pois',collections.Counter(p[2] for p in pois))
gates=[(la,lo) for la,lo,t in nodes.values() if t.get('barrier') in('gate','lift_gate','sliding_gate','swing_gate','turnstile') or t.get('entrance') in('main','yes')]
busst=[(la,lo) for la,lo,t in nodes.values() if t.get('highway')=='bus_stop' or t.get('public_transport') in('platform','station') or t.get('amenity')=='bus_station']
blds=[]
for wid,(nd,t) in ways.items():
    b=t.get('building')
    if b and b not in('roof','no'):
        pts=[nodes[n][:2] for n in nd if n in nodes]
        if pts:
            la=sum(p[0] for p in pts)/len(pts); lo=sum(p[1] for p in pts)/len(pts)
            blds.append((la,lo,1 if (b in('apartments','hotel','dormitory') or (t.get('building:levels','0').isdigit() and int(t.get('building:levels','0'))>=4)) else 0))
print('gates',len(gates),'bus',len(busst),'buildings',len(blds),'apts',sum(b[2] for b in blds))

def tree(pts):
    g=[Point(xy(p[0],p[1])) for p in pts]
    return STRtree(g),g
t_poi,_=tree(pois); t_gate,_=tree(gates); t_bus,_=tree(busst); t_bld,_=tree(blds)

# ---------- cadastro de endereços do Censo 2022 (CNEFE), se cnefe_area.csv existir (ver cnefe.py)
import os, re, csv
CN=None
if os.path.exists('cnefe_area.csv'):
    def est_cat(d):
        # descrição livre do recenseador -> (categoria, peso)
        if re.search(r'BEBIDA|ADEGA',d): return ('food',1)
        if re.search(r'TERRENO|BALDIO',d): return ('lot',1)
        if re.search(r'VAG[OA]|VAZI[OA]|FECHAD|DESOCUPAD|ABANDON|GALPAO|GARAGEM|ESTACIONAMENTO|DEPOSITO|NAO TEM|DESATIVAD',d): return ('dead',1)
        if re.search(r'POSTO (DE )?(GASOLINA|COMBUSTIVEL|SHELL|IPIRANGA|BR)|HOTEL|POUSADA|MOTEL|HOSPITAL|\bUPA\b|DELEGACIA|BOMBEIRO',d): return ('c24',1)
        if re.search(r'\bBAR\b|RESTAURANTE|LANCHONETE|PIZZARIA|HAMBURG|CHURRASC|QUIOSQUE|\bACAI\b|SORVET|PASTEL|CAFETERIA|\bCAFE\b|SUSHI|JAPONES|GALETO|BOTEQUIM|CHOPP|CERVEJ|CONVENIENCIA|ESPETINHO|TAPIOCA',d): return ('food',1)
        if re.search(r'ACADEMIA|CROSSFIT',d): return ('gym',1)
        if re.search(r'SUPERMERCADO|SHOPPING|CENTRO COMERCIAL|\bMERCADO\b|ATACAD',d): return ('shop',3)
        if re.search(r'PADARIA|FARMACIA|DROGA|HORTIFRUTI|MERCADINHO|MERCEARIA|ACOUGUE',d): return ('shop',1.5)
        if d in('','SEM NOME','NAO IDENTIFICADO','INDETERMINADO','XXX','0'): return ('shop',0.5)
        return ('shop',1)
    cn_pts={k:[] for k in('dom','shop','food','c24','gym','sch','obra','lot','dead','port')}
    cn_w={k:[] for k in cn_pts}
    groups=collections.defaultdict(list)
    n_cn=0
    for r in csv.DictReader(open('cnefe_area.csv',encoding='utf-8')):
        la=float(r['lat']); lo=float(r['lon']); e=r['especie']; n_cn+=1
        if e in('1','2'):
            cat,w=('dom',1)
            if r['numero'] not in('','0','SN'): groups[(r['logradouro'],r['numero'])].append((la,lo))
        elif e=='4': cat,w=('sch',1)
        elif e=='5': cat,w=('shop',1)
        elif e=='8': cat,w=('shop',0.5)
        elif e=='7': cat,w=('obra',1)
        elif e=='6': cat,w=est_cat(r['desc'])
        else: continue
        cn_pts[cat].append((la,lo)); cn_w[cat].append(w)
    for k,g in groups.items():           # dez ou mais moradias no mesmo número: prédio ou condomínio, provável portaria
        if len(g)>=10:
            cn_pts['port'].append((sum(x[0] for x in g)/len(g),sum(x[1] for x in g)/len(g))); cn_w['port'].append(1)
    CN={k:(STRtree([Point(xy(a,b)) for a,b in v]),v,cn_w[k]) for k,v in cn_pts.items() if v}
    print('CNEFE',n_cn,{k:len(v) for k,v in cn_pts.items()})
def cn_sum(cat,ls,rad):
    if CN is None or cat not in CN: return 0
    t,pts,ws=CN[cat]; s=0
    for i in t.query(ls.buffer(rad)):
        if ls.distance(Point(xy(*pts[i])))<=rad: s+=ws[i]
    return s
# ---------- postes de luz e fotos de rua do Mapillary, se mapillary_area.csv existir (ver mapillary.py)
ML=None
if os.path.exists('mapillary_area.csv'):
    ml_l=[]; ml_f=[]; ml_fy=[]
    for r in csv.DictReader(open('mapillary_area.csv',encoding='utf-8')):
        pt=Point(xy(float(r['lat']),float(r['lon'])))
        if r['tipo']=='L': ml_l.append(pt)
        else: ml_f.append(pt); ml_fy.append(int(r['ano']))
    ML=(STRtree(ml_l),ml_l,STRtree(ml_f),ml_f,ml_fy)
    print('Mapillary postes',len(ml_l),'pontos com foto',len(ml_f))
def ml_of(ls):
    # devolve (postes a até 18 m, fração do trecho com foto a até 20 m, ano da foto mais recente)
    lt,lp,ft,fp,fy=ML
    nl=sum(1 for i in lt.query(ls.buffer(18)) if ls.distance(lp[i])<=18)
    k=max(1,int(round(ls.length/20))); hit=0; yr=0
    for j in range(k+1):
        q=ls.interpolate(j/k,normalized=True); ok=False
        for i in ft.query(q.buffer(20)):
            if q.distance(fp[i])<=20: ok=True; yr=max(yr,fy[i])
        hit+=ok
    return nl,hit/(k+1),yr
# ---------- pedidos de reparo de iluminação do 1746 por quadrado de 100 m, se chamados1746_area.csv existir (ver chamados1746.py)
C17=None
if os.path.exists('chamados1746_area.csv'):
    from shapely.geometry import box
    c_box=[]; c_n=[]; c_p=[]; c_last=''
    for r in csv.DictReader(open('chamados1746_area.csv',encoding='utf-8')):
        x,y=xy(float(r['lat']),float(r['lon']))
        c_box.append(box(x-50,y-50,x+50,y+50)); c_n.append(min(int(r['n12']),30)); c_p.append(int(r['pend'])); c_last=r['ultimo_dia']
    C17=(STRtree(c_box),c_box,c_n,c_p)
    print('1746 quadrados com pedido de iluminação',len(c_box),'até',c_last)
def c17_of(ls):
    # (pedidos em 12 meses, média dos quadrados por onde o trecho passa, pesada pelo comprimento; maior número de pedidos sem conserto)
    t,bx,cn,cp=C17; s=0.0; pd=0
    for i in t.query(ls):
        l=ls.intersection(bx[i]).length
        if l>0: s+=cn[i]*l
        if l>=10: pd=max(pd,cp[i])
    return s/max(ls.length,1),pd
CN_COLS=[('dom',40),('port',45),('shop',45),('food',45),('c24',45),('gym',45),('sch',60),('obra',40),('lot',40),('dead',40)]

# ---------- names
names=[]; nidx={}
def name_i(t):
    n=t.get('name')
    if not n: return -1
    if n not in nidx: nidx[n]=len(names); names.append(n)
    return nidx[n]
MOTOR={0,1,2,3,4,5,10}
for p in pieces:
    t=p['t']; ls=LineString([xy(a[1],a[2]) for a in p['pts']]); p['ls']=ls
    c=CLS[t['highway']]
    if c==7 and t.get('footway')=='sidewalk': pass
    p['c']=c; p['n']=name_i(t)
    lit=t.get('lit'); p['lit']=1 if lit in('yes','24/7','automatic') else (0 if lit in('no','disused') else -1)
    p['br']=1 if t.get('bridge') and t.get('bridge')!='no' else 0
    p['tu']=1 if t.get('tunnel') and t.get('tunnel')!='no' else 0
    p['unp']=1 if t.get('surface') in('unpaved','ground','dirt','sand','grass','gravel','earth','mud') else 0
    L=max(ls.length,0.1)
    cats=collections.Counter()
    for i in t_poi.query(ls.buffer(45)):
        la,lo,cat,w,_=pois[i]
        if cat=='pol': continue
        if ls.distance(Point(xy(la,lo)))<=45: cats[cat]+=w
    for i in t_poi.query(ls.buffer(260)):
        la,lo,cat,w,_=pois[i]
        if cat=='pol' and ls.distance(Point(xy(la,lo)))<=260: cats['pol']=1
    p['shop']=cats['shop']; p['food']=cats['food']; p['c24']=cats['c24']; p['gym']=cats['gym']; p['sch']=cats['sch']; p['pol']=cats['pol']; p['life']=cats['life']
    p['gate']=sum(1 for i in t_gate.query(ls.buffer(32)) if ls.distance(Point(xy(*gates[i])))<=32)
    p['bus']=sum(1 for i in t_bus.query(ls.buffer(45)) if ls.distance(Point(xy(*busst[i])))<=45)
    nb=0;na=0
    for i in t_bld.query(ls.buffer(45)):
        if ls.distance(Point(xy(blds[i][0],blds[i][1])))<=45:
            nb+=1; na+=blds[i][2]
    p['bld']=nb; p['apt']=na
    p['vac']=ls.intersection(wild_buf).length/L if wild_b.intersects(ls) else 0.0
    p['wat']=ls.intersection(wat_geom).length/L
    p['park']=ls.intersection(park_buf).length/L
    p['orla']=1 if ls.intersects(beach_buf) else 0
    if CN is not None:
        for cat,rad in CN_COLS: p['cn_'+cat]=cn_sum(cat,ls,rad)
    if ML is not None: p['ml_n'],p['ml_cov'],p['ml_yr']=ml_of(ls)
    if C17 is not None: p['c17_n'],p['c17_p']=c17_of(ls)
# label sequence along street
byname=collections.defaultdict(list)
for i,p in enumerate(pieces):
    if p['n']>=0: byname[p['n']].append(i)
for n,idxs in byname.items():
    cs=[pieces[i]['ls'].interpolate(0.5,normalized=True) for i in idxs]
    xs=[c.x for c in cs]; ys_=[c.y for c in cs]
    horiz=(max(xs)-min(xs))>=(max(ys_)-min(ys_))
    order=sorted(range(len(idxs)),key=lambda k:(xs[k] if horiz else ys_[k]))
    for s,k in enumerate(order): pieces[idxs[k]]['seq']=s
beach_nodes=[i for i,(la,lo) in enumerate(gnodes) if beach_near.contains(Point(xy(la,lo)))]
print('beach access nodes',len(beach_nodes))
# stats
print('lit',collections.Counter(p['lit'] for p in pieces))
print('cls',collections.Counter(p['c'] for p in pieces))
for k in('shop','food','c24','gate','bus','bld','apt','vac','wat','park','orla','pol'):
    print(k,sum(1 for p in pieces if p[k]>0))
if ML is not None:
    tot=sum(p['len'] for p in pieces)
    print('Mapillary: vias fotografadas (>=70%% do trecho) %.0f%% do comprimento'%(100*sum(p['len'] for p in pieces if p['ml_cov']>=0.7)/tot))
    for lab,v in(('lit=sim',1),('lit=nao',0),('sem dado',-1)):
        s=[p for p in pieces if p['lit']==v and p['ml_cov']>=0.7 and p['len']>=30]
        if s: print('  OSM',lab,'trechos fotografados',len(s),'com poste detectado %.0f%%'%(100*sum(1 for p in s if p['ml_n']>0)/len(s)),'postes por 100 m (mediana) %.1f'%sorted(100*p['ml_n']/p['len'] for p in s)[len(s)//2])
    print('  ano da foto mais recente',sorted(collections.Counter(p['ml_yr'] for p in pieces if p['ml_yr']).items()))
    alld=[]
    tr=STRtree([p['ls'] for p in pieces]); 
    for pt in ML[1][::5]:
        c=tr.query(pt.buffer(80)); alld.append(min((pieces[i]['ls'].distance(pt) for i in c),default=999))
    alld.sort(); print('  distancia poste->via mais proxima: mediana %.1f m, p90 %.1f m, sem via a 80 m %.0f%%'%(alld[len(alld)//2],alld[int(len(alld)*.9)],100*sum(1 for x in alld if x>=999)/len(alld)))
if C17 is not None:
    w=[p for p in pieces if p['c17_n']>0]; v=sorted(p['c17_n'] for p in w)
    print('1746: trechos com pedido %d de %d; por trecho: mediana %.1f p75 %.1f p90 %.1f max %.1f; com pedido sem conserto %d'%(len(w),len(pieces),v[len(v)//2],v[int(len(v)*.75)],v[int(len(v)*.9)],v[-1],sum(1 for p in pieces if p['c17_p'])))
    for lab,f in(('OSM iluminada',lambda p:p['lit']==1),('OSM sem luz',lambda p:p['lit']==0),('Mapillary com poste',lambda p:p['lit']<0 and ML is not None and p['ml_cov']>=.7 and p['ml_n']>0),('Mapillary sem poste',lambda p:p['lit']<0 and ML is not None and p['ml_cov']>=.7 and p['ml_n']==0),('sem dado de luz',lambda p:p['lit']<0 and (ML is None or p['ml_cov']<.7))):
        s=[p for p in pieces if f(p)]
        if s: print('   %-20s trechos %5d com pedido %3.0f%% média %.1f'%(lab,len(s),100*sum(1 for p in s if p['c17_n']>0)/len(s),sum(p['c17_n'] for p in s)/len(s)))
    if CN is not None:
        import statistics
        a=[p['c17_n'] for p in pieces]; d=[min(p['cn_dom'],400) for p in pieces]
        print('   correlação pedidos x moradias por trecho: %.2f'%statistics.correlation(a,d))
litlen=sum(p['len'] for p in pieces if p['lit']>=0); print('lit coverage by length %.1f%%'%(100*litlen/sum(p['len'] for p in pieces)))

# ---------- output
def ring(coords,tol=0):
    out=[]
    for x,y in coords:
        la,lo=ll(x,y); a,b=q(la,lo); out+= [a,b]
    return out
def polys_out(geom,simp=2.0,minarea=150):
    res=[]
    if geom is None or geom.is_empty: return res
    geoms=list(geom.geoms) if hasattr(geom,'geoms') else [geom]
    view=Polygon([xy(S-0.02,W-0.02),xy(S-0.02,E+0.02),xy(N+0.02,E+0.02),xy(N+0.02,W-0.02)])
    for g in geoms:
        if g.geom_type!='Polygon' or g.area<minarea: continue
        g=g.intersection(view).simplify(simp)
        for gg in (list(g.geoms) if hasattr(g,'geoms') else [g]):
            if gg.geom_type=='Polygon' and not gg.is_empty and gg.area>=minarea:
                res.append([ring(gg.exterior.coords)]+[ring(r.coords) for r in gg.interiors if Polygon(r).area>400])
    return res
out=[]
out.append({"k":"meta","bbox":[S,W,N,E],"kx":KX,"ky":KY,"n_nodes":len(gnodes),"n_edges":len(pieces),"osm_date":"2026-12-25","lit_cov":round(100*litlen/sum(p['len'] for p in pieces),1),"cnefe":CN is not None,"mapillary":ML is not None,"c1746":c_last if C17 is not None else "",
    "light_cov":round(100*sum(p['len'] for p in pieces if p['lit']>=0 or (ML is not None and p['ml_cov']>=0.7))/sum(p['len'] for p in pieces),1)})
nd=[]; 
for la,lo in gnodes: nd+=list(q(la,lo))
# ---------- tiroteios registrados pelo Fogo Cruzado, se fogocruzado_cidade.csv existir
# O arquivo é o "CSV detalhado" da página pública de busca do Fogo Cruzado (api.fogocruzado.org.br/search):
# estado Rio de Janeiro, cidade Rio de Janeiro, últimos 12 meses, tipo "Completo". Baixe pelo navegador, à mão.
# Os termos do Fogo Cruzado pedem que a fonte seja citada.
FC_CSV_ATRASO_H=6   # a exportação mostra a hora 6 h antes da que o serviço informa (conferido em 50 registros, navegador em UTC;
                    # num navegador com outro fuso a diferença pode ser outra e o dia de registros da madrugada pode sair errado)
if os.path.exists('fogocruzado_cidade.csv'):
    import datetime
    occ={}; ultimo=None
    for r in csv.DictReader(open('fogocruzado_cidade.csv',encoding='utf-8')):
        try:
            la=float(r['latitude']); lo=float(r['longitude'])
            d=datetime.datetime.strptime(r['data'].strip(),'%d/%m/%Y, %H:%M:%S').replace(tzinfo=datetime.timezone.utc)+datetime.timedelta(hours=FC_CSV_ATRASO_H)
        except (ValueError,KeyError): continue
        ultimo=d if ultimo is None or d>ultimo else ultimo
        o=occ.setdefault(r['id'],[la,lo,d,r['police_action'].strip()=='true',False,r['main_reason'].strip()[:60]])
        if r.get('id_victim','').strip(): o[4]=True
    fcv=[[round(la,5),round(lo,5),int(d.timestamp()*1000),(1 if pa else 0)|(2 if vi else 0),why]
         for la,lo,d,pa,vi,why in sorted(occ.values(),key=lambda o:o[2],reverse=True) if S<=la<=N and W<=lo<=E]
    out[0]['fc_date']=(ultimo-datetime.timedelta(hours=3)).strftime('%Y-%m-%d'); out.append({"k":"fc","v":fcv})
    print('Fogo Cruzado: na cidade',len(occ),'na área',len(fcv),'até',out[0]['fc_date'])
out.append({"k":"nodes","v":nd})
out.append({"k":"beach_nodes","v":beach_nodes})
out.append({"k":"names","v":names})
cols=collections.defaultdict(list)
for p in pieces:
    cols['a'].append(p['a']); cols['b'].append(p['b']); cols['l'].append(round(p['len']))
    cols['c'].append(p['c']); cols['n'].append(p['n']); cols['s'].append(p.get('seq',0))
    g=[]
    for a in p['pts'][1:-1]: g+=list(q(a[1],a[2]))
    cols['g'].append(g)
    cols['lit'].append(p['lit'])
    fl=p['br']|(p['tu']<<1)|(p['unp']<<2)|(p['orla']<<3)|((1 if p['pol'] else 0)<<4)|((1 if p['life'] else 0)<<5)
    cols['fl'].append(fl)
    for k in('shop','food','c24','gym','sch'): cols[k].append(round(min(p[k],9)*2)/2 if p[k]%1 else int(min(p[k],9)))
    cols['gate'].append(min(p['gate'],6)); cols['bus'].append(min(p['bus'],4)); cols['bld'].append(min(p['bld'],20)); cols['apt'].append(min(p['apt'],8))
    for k in('vac','wat','park'): cols[k].append(round(p[k]*10))
    if C17 is not None:
        cols['l12'].append(round(p['c17_n']*2)/2); cols['lpd'].append(min(p['c17_p'],9))
    if ML is not None:
        cols['mln'].append(min(p['ml_n'],15)); cols['mlc'].append(round(p['ml_cov']*10))
    if CN is not None:
        cols['cdom'].append(min(int(p['cn_dom']),400)); cols['cport'].append(min(int(p['cn_port']),8))
        for k in('shop','food','c24','gym','sch'): cols['c'+k].append(round(min(p['cn_'+k],12)*2)/2)
        for k in('obra','lot','dead'): cols['c'+k].append(min(int(p['cn_'+k]),9))
for k,v in cols.items(): out.append({"k":"e_"+k,"v":v})
out.append({"k":"poly_sea","v":polys_out(sea_poly,3)})
out.append({"k":"poly_beach","v":polys_out(beach_u,2)})
out.append({"k":"poly_water","v":polys_out(water_u,2,300)})
out.append({"k":"poly_wild","v":polys_out(wild_u,4,1500)})
out.append({"k":"poly_park","v":polys_out(park_u,2,300)})
cv=[]
for g in canals:
    g=g.simplify(2); cv.append(ring(g.coords))
out.append({"k":"lines_canal","v":cv})
pv=[]
for la,lo,cat,w,name in pois:
    if name: a,b=q(la,lo); pv.append([a,b,cat,name])
out.append({"k":"pois","v":pv})
with open('../data.json','w') as f:
    f.write('[\n'+',\n'.join(json.dumps(r,ensure_ascii=False,separators=(',',':')) for r in out)+'\n]\n')
import os; print('data.json',os.path.getsize('../data.json'),'names',len(names),'named pois',len(pv))
