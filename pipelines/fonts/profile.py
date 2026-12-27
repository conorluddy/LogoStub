"""Inspect pinned fixtures offline. Only rebuild when a file or analysis version changes."""
import hashlib
import json
from pathlib import Path
from statistics import median
from fontTools.ttLib import TTFont
from fontTools.pens.boundsPen import BoundsPen

root = Path(__file__).resolve().parents[2]
base = root / 'fixtures/v1'
out = root / 'packages/catalogue/profiles.json'
version = 1

def profile(path):
    if path.stat().st_size > 16 * 1024**2:
        raise ValueError('font too large')
    with TTFont(path, lazy=True) as f:
        if len(f.reader.tables) > 160 or any(t.length > 12*1024**2 for t in f.reader.tables.values()):
            raise ValueError('table budget exceeded')
        cmap = f.getBestCmap()
        ranges = []
        for cp in sorted(cmap):
            if ranges and cp == ranges[-1][1]+1:
                ranges[-1][1] = cp
            else:
                ranges.append([cp, cp])
        glyphs = f.getGlyphSet()
        def measure(letter):
            glyph = glyphs[cmap[ord(letter)]]
            pen = BoundsPen(glyphs)
            glyph.draw(pen)
            return round(pen.bounds[3])
        widths = [glyphs[cmap[ord(c)]].width for c in 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz']
        features = set()
        for tag in ('GSUB','GPOS'):
            if tag in f and f[tag].table.FeatureList:
                features.update(r.FeatureTag for r in f[tag].table.FeatureList.FeatureRecord)
        return dict(version=version,designer=f['name'].getDebugName(9),coverage=ranges,
                    capHeight=measure('H'),xHeight=measure('x'),medianWidth=median(widths),
                    features=sorted(features))

if __name__ == '__main__':
    old = json.loads(out.read_text()) if out.exists() else {}
    new = {}
    for item in json.loads((base/'manifest.json').read_text()):
        path = base/'fonts'/(item['id']+'.ttf')
        key = hashlib.sha256(path.read_bytes()).hexdigest()
        if key != item['digest']:
            raise ValueError(item['id']+' digest mismatch')
        new[key] = old[key] if old.get(key,{}).get('version') == version else profile(path)
    out.write_text(json.dumps(new, sort_keys=True, separators=(',',':'))+'\n')
