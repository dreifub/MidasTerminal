"""Regenerate dashboard/spell_names.js and dashboard/name_targets.txt.

spell_names.js  - names of the enchanting spells in dashboard/crafting.js, taken from the
                  classic spell table (cmangos mangos-classic sql/base/dbc/original_data/Spell.sql).
                  WoW Forever-only enchants are not in that table; the MidasFarm addon reads
                  those from the game client (GetSpellInfo) and the dashboard picks them up.
name_targets.txt - for the collector: line 1 = item IDs the bundled items.js already names
                  (as ranges), line 2 = crafting item IDs it does not name, so the collector
                  looks them up from Blizzard even when they are not on the AH.

usage: python3 tools/build_names.py path/to/Spell.sql
"""
import json, os, re, subprocess, sys

here = os.path.dirname(os.path.abspath(__file__)); root = os.path.dirname(here)
dash = os.path.join(root, 'dashboard')


def load_js(name, var):
    out = subprocess.run(['node', '-e', f'global.window=global;require({json.dumps(os.path.join(dash, name))});'
                          f'process.stdout.write(JSON.stringify(window.{var}))'], capture_output=True, text=True, check=True)
    return json.loads(out.stdout)


def spell_names(path):
    s = open(path, encoding='utf-8', errors='replace').read()
    head = s[s.index('CREATE TABLE'):s.index(') ENGINE')]
    cols = re.findall(r'^\s*`(\w+)`', head, re.M)
    ni = cols.index('SpellName')
    names = {}
    body = s[s.index('INSERT'):]
    for m in re.finditer(r"\((\d+),((?:[^'()]|'(?:[^'\\]|\\.|'')*')*)\)", body):
        vals = re.findall(r"'((?:[^'\\]|\\.|'')*)'|(-?[\d.]+)", m.group(2))
        allv = [v[0] if v[1] == '' else v[1] for v in vals]
        if len(allv) >= ni:
            names[int(m.group(1))] = allv[ni - 1].replace("\\'", "'").replace("''", "'")
    return names


def ranges(ids):
    ids = sorted(ids); out = []; a = b = ids[0]
    for x in ids[1:]:
        if x == b + 1: b = x
        else: out.append(f'{a}-{b}' if a != b else str(a)); a = b = x
    out.append(f'{a}-{b}' if a != b else str(a))
    return out


craft = load_js('crafting.js', 'MIDAS_CRAFT')
items = {int(k) for k in load_js('items.js', 'MIDAS_ITEMS')}

S = spell_names(sys.argv[1])
ench = [e[0] for e in craft['ench']]
sp = {str(i): S[i] for i in ench if i in S}
with open(os.path.join(dash, 'spell_names.js'), 'w', encoding='utf-8') as f:
    f.write('/* Enchanting spell names (classic spell table). WoW Forever-only enchants come from the game via MidasFarm. */\n')
    f.write('window.MIDAS_SPELLS = ' + json.dumps(sp, separators=(',', ':'), ensure_ascii=False) + ';\n')

ids = set()
for r in craft['rec']:
    ids.add(r[0]); ids.update(x[0] for x in r[7])
for e in craft['ench']:
    ids.update(x[0] for x in e[4])
ids.update(int(k) for k in craft['teach'])
for bands in craft['de'].values():
    for b in bands: ids.update(x[0] for x in b[2])
need = sorted(i for i in ids if i > 0 and i not in items)
with open(os.path.join(dash, 'name_targets.txt'), 'w') as f:
    f.write(','.join(ranges(items)) + '\n' + ','.join(map(str, need)) + '\n')

print(f'enchants {len(ench)}: {len(sp)} named from the spell table, {len(ench) - len(sp)} Forever-only (named in game)')
print(f'crafting item IDs not in items.js: {len(need)}')
