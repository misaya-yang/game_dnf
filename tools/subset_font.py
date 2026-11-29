#!/usr/bin/env python3
"""从整个游戏 HTML/JS/CSS 提取字集，生成离线 WOFF 字体。需要 fontTools。"""
from pathlib import Path
from fontTools import subset
from fontTools.ttLib import TTFont
import html, json, re, unicodedata

ROOT = Path(__file__).resolve().parents[1]
SOURCE = Path('/usr/share/fonts/opentype/noto/NotoSerifCJK-Regular.ttc')
DEST = ROOT / 'assets' / 'ashen-serif.woff'

def collect():
    files = sorted(p for p in ROOT.rglob('*') if p.suffix in ('.html', '.js', '.css') and 'node_modules' not in p.parts)
    chars = set(chr(i) for i in range(32, 127))
    for path in files:
        text = path.read_text(encoding='utf-8')
        chars.update(text)
        chars.update(html.unescape(text))
        for brace, fixed, short in re.findall(r'\\u\{([0-9a-fA-F]{1,6})\}|\\u([0-9a-fA-F]{4})|\\x([0-9a-fA-F]{2})', text):
            chars.add(chr(int(brace or fixed or short, 16)))
        if path.suffix == '.css':
            for escaped in re.findall(r'\\([0-9a-fA-F]{1,6})(?:\s|(?=[^0-9a-fA-F])|$)', text):
                cp = int(escaped, 16)
                if 0 < cp <= 0x10FFFF:
                    chars.add(chr(cp))
    chars = {c for c in chars if unicodedata.category(c) not in ('Cc', 'Cf', 'Cs')}
    return files, chars

files, chars = collect()
font = TTFont(SOURCE, fontNumber=2)
source_cmap = font.getBestCmap()
missing_source = sorted((c for c in chars if ord(c) not in source_cmap), key=ord)
options = subset.Options()
options.font_number = 2
options.flavor = 'woff'
options.layout_features = ['*']
options.name_IDs = ['*']
options.name_legacy = True
options.name_languages = ['*']
options.notdef_glyph = True
options.notdef_outline = True
options.recommended_glyphs = True
subsetter = subset.Subsetter(options=options)
subsetter.populate(unicodes={ord(c) for c in chars if ord(c) in source_cmap})
subsetter.subset(font)
# Clearly name the modified subset while retaining copyright and license metadata.
renames = {1: 'Ashen Serif', 2: 'Regular', 3: 'AshenSerif-Regular-1.2-Subset', 4: 'Ashen Serif Regular', 6: 'AshenSerif-Regular', 16: 'Ashen Serif', 17: 'Regular'}
for record in font['name'].names:
    if record.nameID in renames:
        record.string = renames[record.nameID].encode(record.getEncoding())
if 'CFF ' in font:
    cff = font['CFF '].cff
    cff.fontNames = ['AshenSerif-Regular']
    for top in cff.topDictIndex:
        top.FamilyName = 'Ashen Serif'
        top.FullName = 'Ashen Serif Regular'
font.flavor = 'woff'
font.save(DEST)

verified = TTFont(DEST)
cmap = verified.getBestCmap()
_, current_chars = collect()
missing_subset = sorted((c for c in current_chars if ord(c) in source_cmap and ord(c) not in cmap), key=ord)
cjk = {c for c in current_chars if 0x3400 <= ord(c) <= 0x9FFF or 0x20000 <= ord(c) <= 0x323AF}
missing_cjk = sorted((c for c in cjk if ord(c) not in cmap), key=ord)
report = {
    'source': str(SOURCE), 'font_number': 2, 'format': 'woff', 'output': str(DEST.relative_to(ROOT)),
    'source_files': [str(p.relative_to(ROOT)) for p in files],
    'requested_character_count': len(chars), 'encoded_character_count': len(cmap),
    'chinese_character_count': len(cjk), 'missing_chinese_characters': missing_cjk,
    'missing_supported_characters': missing_subset,
    'source_font_unsupported_characters': [{'character': c, 'codepoint': 'U+%04X' % ord(c)} for c in missing_source],
    'font_bytes': DEST.stat().st_size
}
(ROOT / 'tests' / 'font-coverage.json').write_text(json.dumps(report, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
print(json.dumps(report, ensure_ascii=False, indent=2))
if missing_subset or missing_cjk:
    raise SystemExit('Font subset does not cover all required Chinese/supported characters.')
