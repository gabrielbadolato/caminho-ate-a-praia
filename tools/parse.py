import xml.etree.ElementTree as ET, glob, pickle, collections
nodes={}; ways={}; rels={}
for fn in sorted(glob.glob('osm/t_*.osm')):
    for ev,el in ET.iterparse(fn,events=('end',)):
        if el.tag=='node':
            i=int(el.get('id'))
            if i not in nodes:
                tags={t.get('k'):t.get('v') for t in el.findall('tag')}
                nodes[i]=(float(el.get('lat')),float(el.get('lon')),tags)
            el.clear()
        elif el.tag=='way':
            i=int(el.get('id'))
            if i not in ways:
                ways[i]=([int(n.get('ref')) for n in el.findall('nd')],{t.get('k'):t.get('v') for t in el.findall('tag')})
            el.clear()
        elif el.tag=='relation':
            i=int(el.get('id'))
            if i not in rels:
                rels[i]=([(m.get('type'),int(m.get('ref')),m.get('role')) for m in el.findall('member')],{t.get('k'):t.get('v') for t in el.findall('tag')})
            el.clear()
pickle.dump((nodes,ways,rels),open('osm.pkl','wb'))
print(len(nodes),len(ways),len(rels))
c=collections.Counter()
for nd,t in ways.values():
    for k in ('highway','building','landuse','natural','waterway','leisure','amenity','shop','barrier'):
        if k in t: c[(k,t[k])]+=1
for k,v in c.most_common(70): print(k,v)
c=collections.Counter()
for la,lo,t in nodes.values():
    for k in ('amenity','shop','highway','barrier','emergency','entrance','tourism','leisure','office'):
        if k in t: c[(k,t[k])]+=1
print('--nodes')
for k,v in c.most_common(70): print(k,v)
print('opening_hours', sum(1 for n in nodes.values() if 'opening_hours' in n[2]), sum(1 for w in ways.values() if 'opening_hours' in w[1]))
