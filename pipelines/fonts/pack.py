"""Rebuild the local, licence-tracked fixture pack from reviewed TTFs."""
import hashlib
import json
from pathlib import Path
from fontTools.ttLib import TTFont

base = Path(__file__).resolve().parents[2] / "fixtures/v1"
faces = []
for path in sorted((base / "fonts").glob("*.ttf")):
    with TTFont(path) as font:
        name = font["name"]
        family = name.getDebugName(16) or name.getDebugName(1)
        key = family.lower().replace(" ", "")
        notice = (base / "licenses" / (key + ".txt")).read_bytes()
        assert b"SIL OPEN FONT LICENSE" in notice.upper()
        data = path.read_bytes()
        axes = {a.axisTag: [a.minValue, a.defaultValue, a.maxValue] for a in font["fvar"].axes} if "fvar" in font else {}
        faces.append(dict(
            id=path.stem, family=family, style=name.getDebugName(17) or name.getDebugName(2),
            version=name.getDebugName(5), weight=font["OS/2"].usWeightClass,
            italic=bool(font["head"].macStyle & 2), units=font["head"].unitsPerEm,
            axes=axes, length=len(data), digest=hashlib.sha256(data).hexdigest(),
            source="https://github.com/google/fonts/tree/main/ofl/" + key,
            licence="OFL-1.1", notice="licenses/" + key + ".txt",
            noticeDigest=hashlib.sha256(notice).hexdigest()))
assert faces
(base / "manifest.json").write_text(json.dumps(faces, indent=2, ensure_ascii=False) + "\n")
