"""Extract WoW Forever crafting data from the Midas addon (MIT, see third_party/MIDAS_LICENSE).

Usage: python tools/build_crafting.py <path to Midas/Recipes.lua> <path to Midas/Crafting.lua>
Writes dashboard/crafting.js and addon/MidasFarm/CraftData.lua.
"""
import json, os, re, sys

root = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
rec_src = open(sys.argv[1], encoding='utf-8').read()
craft_src = open(sys.argv[2], encoding='utf-8').read()

blk = rec_src[rec_src.index('if F == "forever" then'):]
nxt = blk.find('\nif F == ', 10)
blk = blk[:nxt] if nxt > 0 else blk
build = re.search(r'build = "([^"]+)"', blk).group(1)

def table(name):
    m = re.search(name + r' = \{(.*?)\},\n', blk, re.S)
    return {int(k): v for k, v in re.findall(r'\[(\d+)\] = ("[^"]*"|\d+)', m.group(1))}
prof = {k: v.strip('"') for k, v in table('prof').items()}
vend = {k: int(v) for k, v in table('vend').items()}
teach = {k: int(v) for k, v in table('teach').items()}

def block(name):
    m = re.search(name + r' = \[\[\n?(.*?)\]\]', blk, re.S)
    return [l.strip() for l in m.group(1).splitlines() if l.strip()]
def reagents(s):
    out = []
    for r in s.split(','):
        if not r: continue
        a, _, b = r.partition('*'); out.append([int(a), int(b or 1)])
    return out
rec = []
for l in block('rec'):
    head, _, rs = l.partition('|')
    p = head.split(':')
    rec.append([int(p[0]), int(p[1]), int(p[2]), int(p[3]), int(p[4]), int(p[5]), int(p[6]), reagents(rs)])
ench = []
for l in block('ench'):
    head, _, rs = l.partition('|')
    p = head.split(':')
    ench.append([int(p[0]), int(p[1]), int(p[2]), int(p[3]), reagents(rs)])

# disenchant table: quality -> [[minIlvl, maxIlvl, [[item, chance, min, max], ...]], ...]
de_src = craft_src[craft_src.index('local DE = {'):craft_src.index('M.DE_TABLE = DE')]
de = {}
for q, body in re.findall(r'\[(\d)\] = \{(.*?)\n  \}', de_src, re.S):
    bands = []
    for lo, hi, res in re.findall(r'\{ (\d+), (\d+),\s+\{ (.*?) \} \}', body):
        items = [[int(a), float(b), int(c), int(d)] for a, b, c, d in re.findall(r'\{ (\d+), ([\d.]+), (\d+), (\d+) \}', res)]
        bands.append([int(lo), int(hi), items])
    de[int(q)] = bands

data = {'build': build, 'prof': prof, 'vend': vend, 'teach': teach, 'rec': rec, 'ench': ench, 'de': de}
hdr = '/* WoW Forever crafting data (client build %s) extracted from the Midas addon by Rebo, MIT license: third_party/MIDAS_LICENSE */\n' % build
with open(os.path.join(root, 'dashboard', 'crafting.js'), 'w', encoding='utf-8', newline='\n') as f:
    f.write(hdr + 'window.MIDAS_CRAFT = ' + json.dumps(data, separators=(',', ':')) + ';\n')

def lua(v):
    if isinstance(v, dict): return '{' + ','.join('[%s]=%s' % (k if isinstance(k, int) else json.dumps(k), lua(x)) for k, x in v.items()) + '}'
    if isinstance(v, list): return '{' + ','.join(lua(x) for x in v) + '}'
    if isinstance(v, str): return json.dumps(v)
    return repr(v)
L = ['-- WoW Forever crafting data (client build %s), extracted from the Midas addon by Rebo (MIT, see third_party/MIDAS_LICENSE)' % build,
     '-- rec = {product, yieldMin, yieldMax, skillLine, yellow, grey, spell, {{reagent, count}, ...}}',
     'local _, NS = ...',
     'NS.CRAFT = {',
     '  prof = ' + lua(prof) + ',', '  vend = ' + lua(vend) + ',', '  rec = {']
L += ['    ' + lua(r) + ',' for r in rec]
L += ['  },', '  ench = ' + lua([e[0] for e in ench]) + ',', '}']
with open(os.path.join(root, 'addon', 'MidasFarm', 'CraftData.lua'), 'w', encoding='utf-8', newline='\n') as f:
    f.write('\n'.join(L) + '\n')
print('build', build, '| professions', prof, '| recipes', len(rec), '| enchants', len(ench), '| vendor reagents', len(vend), '| DE qualities', {q: len(b) for q, b in de.items()})
