# python3 tools/glbinfo.py file.glb  -> node tree, mesh triangle counts, materials, bounds
import json, struct, sys
b = open(sys.argv[1], 'rb').read()
jl = struct.unpack_from('<I', b, 12)[0]; g = json.loads(b[20:20 + jl])
acc = g['accessors']
def tris(mi): return sum((acc[p['indices']]['count'] if 'indices' in p else acc[p['attributes']['POSITION']]['count']) // 3 for p in g['meshes'][mi]['primitives'])
total = 0
def walk(i, d):
    global total
    n = g['nodes'][i]; t = tris(n['mesh']) if 'mesh' in n else 0; total += t
    mats = sorted({g['materials'][p['material']].get('name','?') for p in g['meshes'][n['mesh']]['primitives'] if 'material' in p}) if 'mesh' in n else ''
    if d < 4: print('  ' * d + f"{n.get('name')} tris={t} T={n.get('translation')} {mats}")
    for c in n.get('children', []): walk(c, d + 1)
for r in g['scenes'][0]['nodes']: walk(r, 0)
print('total tris', total, '| meshes', len(g['meshes']), '| materials', len(g['materials']), '| images', len(g.get('images', [])))
print('extensions', g.get('extensionsUsed'))
print('materials', [m.get('name','?') for m in g['materials']])
for a in acc:
    if a.get('type') == 'VEC3' and 'max' in a and a['count'] > 3000: print(' big POSITION acc', a['count'], [round(x, 2) for x in a['min']], [round(x, 2) for x in a['max']])
