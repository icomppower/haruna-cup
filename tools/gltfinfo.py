# python3 tools/gltfinfo.py scene.gltf -> node tree with world-ish info, materials + textures
import json, sys
g = json.load(open(sys.argv[1])); acc = g['accessors']
def tris(mi): return sum((acc[p['indices']]['count'] if 'indices' in p else acc[p['attributes']['POSITION']]['count']) // 3 for p in g['meshes'][mi]['primitives'])
def bb(mi):
    lo=[1e9]*3; hi=[-1e9]*3
    for p in g['meshes'][mi]['primitives']:
        a=acc[p['attributes']['POSITION']]
        for k in range(3): lo[k]=min(lo[k],a['min'][k]); hi[k]=max(hi[k],a['max'][k])
    return [round(x,2) for x in lo],[round(x,2) for x in hi]
tot=0
def walk(i, d):
    global tot
    n = g['nodes'][i]; s=''
    if 'mesh' in n:
        t=tris(n['mesh']); tot+=t; mats=sorted({g['materials'][p['material']].get('name','?') for p in g['meshes'][n['mesh']]['primitives'] if 'material' in p}); s=f" tris={t} bb={bb(n['mesh'])} {mats}"
    x = ' M' if 'matrix' in n else (' T' + str([round(v,2) for v in n['translation']]) if 'translation' in n else '')
    if d < 6: print('  ' * d + f"{n.get('name')}{x}{s}")
    for c in n.get('children', []): walk(c, d + 1)
for r in g['scenes'][0]['nodes']: walk(r, 0)
print('total tris', tot, 'materials', len(g['materials']))
for m in g['materials']:
    p=m.get('pbrMetallicRoughness',{}); t=p.get('baseColorTexture'); img=g['images'][g['textures'][t['index']]['source']]['uri'] if t else None
    print(' ', m.get('name'), [round(x,2) for x in p.get('baseColorFactor',[1,1,1,1])], 'metal',p.get('metallicFactor',1),'rough',p.get('roughnessFactor',1), 'tex', img, 'alpha', m.get('alphaMode'), 'emis', m.get('emissiveFactor'))
