#!/usr/bin/env python3
"""Build data/notes.js (and data/notes.json for the voice tool) from content/unit-*.md.

Markdown subset: "# UNIT n - Title", "## section", "### subheading", paragraphs, "- " and "1. " lists
(two-space indented items join their parent), pipe tables, **bold**, *italic*, and [TB] tags.
Every block gets `html` for display and `say` for narration. Standard library only:
    python3 tools/build.py
"""
import html
import json
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
ACRONYMS = ["KPIs", "KPI", "MBO", "MBE", "CSR", "HRM", "HR", "ROI", "ESG", "SDGs", "SDG", "EV", "AI", "UN", "SWOT",
            "PESTLE", "POSDCORB", "ICAI", "NGOs", "NGO"]
SPELL = {"KPIs": "K P I's", "KPI": "K P I", "MBO": "M B O", "MBE": "M B E", "CSR": "C S R", "HRM": "H R M",
         "HR": "H R", "ROI": "R O I", "ESG": "E S G", "SDGs": "S D G's", "SDG": "S D G", "EV": "E V", "AI": "A I",
         "UN": "U N", "SWOT": "swot", "PESTLE": "pestle", "POSDCORB": "posdcorb", "ICAI": "I C A I",
         "NGOs": "N G O's", "NGO": "N G O"}
ORDINALS = ["First", "Second", "Third", "Fourth", "Fifth", "Sixth", "Seventh", "Eighth", "Ninth", "Tenth"]
NUMERIC_HEADS = {"no.", "no", "#", "s.no.", "s.no"}
PLAIN_HEADS = {"meaning", "description", "explanation", "what it measures", "main idea", "key idea", "purpose",
               "responsibility", "name", "style", "principle", "kpi", "limit", "indian law", "roles", "business contribution"}
BASIS_HEADS = {"basis", "point", "aspect", "pair", ""}


def lakh(m):
    n = int(m.group(0).replace(",", ""))
    return f"{n // 100000} lakh" if n % 100000 == 0 else f"{n / 100000:g} lakh"


SAY_SUBS = [
    (r"\[TB\]", ""), (r"\*\*|\*|`", ""), (r"\b\d{1,2},\d{2},\d{3}\b", lakh), (r"\b(\d),(\d)\b", r"\1 \2"),
    (r"(\d)\s*-\s*(\d)", r"\1 to \2"), (r"\betc\.", "and so on"), (r"\(\s*", ", "), (r"\s*\)", ","),
    (r"\b(" + "|".join(ACRONYMS) + r")\b", lambda m: SPELL[m.group(1)]), (r";", ","), (r",\s*([.,:])", r"\1"),
    (r"\b([A-Z])-(?=[A-Z]\b)", r"\1 "), (r"→", " leads to "), (r"\bRs\.? ?", "rupees "),
    (r"₹ ?", "rupees "), (r"\be\.g\.", "for example"), (r"\bi\.e\.", "that is"), (r"&", " and "),
    (r"\bvs\.?\b", "versus"), (r"(\w)/(\w)", r"\1 or \2"), (r"\s+", " "), (r"\s+([.,:])", r"\1"),
    (r",\s*,", ","), (r"^[A-H]\.\s+", ""),
]


def inline(text):
    out = html.escape(text, quote=False)
    out = re.sub(r"\*\*(.+?)\*\*", r"<b>\1</b>", out)
    out = re.sub(r"\*(.+?)\*", r"<i>\1</i>", out)
    return out.replace("[TB]", '<span class="tag" title="Added from the textbook">TB</span>')


def say(text):
    for pattern, repl in SAY_SUBS:
        text = re.sub(pattern, repl, text)
    text = text.strip()
    return text if not text or text[-1] in ".?!:" else text + "."


def say_table(head, body):
    h = [x.strip().lower() for x in head]
    clean = lambda t: say(t).rstrip(".")
    if h[0] in BASIS_HEADS:
        cols = [x for x in head[1:] if x]
        intro = f"Comparing {' and '.join(cols)}. " if cols else ""
        rows = []
        for r in body:
            parts = [f"{head[i]}: {clean(c)}" if head[i] else clean(c) for i, c in enumerate(r[1:], 1) if c]
            rows.append(f"{clean(r[0])}. " + ". ".join(parts) + ".")
        return intro + " ".join(rows)
    if len(head) == 2 and h[1] not in PLAIN_HEADS and h[0] not in NUMERIC_HEADS:
        return " ".join(f"{clean(head[i])}: " + ", ".join(clean(r[i]) for r in body if r[i]) + "." for i in range(2))
    start = 1 if h[0] in NUMERIC_HEADS else 0
    rows = []
    for r in body:
        subject = clean(r[start])
        if re.fullmatch(r"[\d ,]+", subject):
            subject = f"{head[start]} {subject}"
        parts = []
        for i in range(start + 1, len(r)):
            if not r[i]:
                continue
            if h[i] in ("example", "examples"):
                parts.append(f"for example, {clean(r[i])}")
            elif h[i] in PLAIN_HEADS:
                parts.append(clean(r[i]))
            else:
                parts.append(f"{head[i].lower()}, {clean(r[i])}")
        rows.append(f"{subject}: " + ", ".join(parts) + ".")
    return " ".join(rows)


def cells(line):
    return [c.strip() for c in line.strip().strip("|").split("|")]


def parse_unit(path):
    lines = path.read_text(encoding="utf-8").splitlines()
    unit, section, i = None, None, 0
    while i < len(lines):
        line = lines[i].rstrip()
        if line.startswith("# "):
            m = re.match(r"#\s*UNIT\s*(\d+)\s*-\s*(.+)", line)
            unit = {"n": int(m.group(1)), "title": m.group(2).strip(), "sections": []}
        elif line.startswith("## "):
            title = line[3:].strip()
            plain = re.sub(r"^\d+(\.\d+)*\s*", "", title)
            section = {"title": title.replace("[TB]", "").strip(), "tb": "[TB]" in title, "blocks": []}
            lead = f"Unit {unit['n']}. {unit['title']}. " if not unit["sections"] else ""
            section["blocks"].append({"type": "title", "html": inline(title), "say": say(lead + plain)})
            unit["sections"].append(section)
        elif line.startswith("### "):
            t = line[4:].strip()
            section["blocks"].append({"type": "h", "html": inline(t), "say": say(t)})
        elif line.startswith("|"):
            rows = []
            while i < len(lines) and lines[i].startswith("|"):
                if not re.match(r"^\|[\s:|-]+\|?$", lines[i]):
                    rows.append(cells(lines[i]))
                i += 1
            head, body = rows[0], rows[1:]
            spoken = say_table(head, body)
            section["blocks"].append({"type": "table", "head": [inline(h) for h in head],
                                      "rows": [[inline(c) for c in r] for r in body], "say": say(spoken)})
            continue
        elif re.match(r"^(- |\d+\. )", line):
            ordered = bool(re.match(r"^\d+\. ", line))
            items = []
            while i < len(lines) and (re.match(r"^(\s*- |\s*\d+\. )", lines[i])
                                      or (items and lines[i].startswith("  ") and lines[i].strip())):
                raw = lines[i]
                text = re.sub(r"^\s*(- |\d+\. )", "", raw).strip()
                if raw.startswith("  ") and items:
                    items[-1] += " " + text
                else:
                    items.append(text)
                i += 1
            spoken = " ".join(f"{ORDINALS[n] if n < 10 else 'Next'}, {say(t)}" if ordered else say(t)
                              for n, t in enumerate(items))
            section["blocks"].append({"type": "ol" if ordered else "ul", "items": [inline(t) for t in items],
                                      "say": say(spoken)})
            continue
        elif line and not line.startswith("---") and section is not None:
            para = [line.lstrip("> ")]
            while i + 1 < len(lines) and lines[i + 1].strip() and not re.match(r"^(#|\||- |\d+\. |---)", lines[i + 1]):
                i += 1
                para.append(lines[i].strip().lstrip("> "))
            text = " ".join(para)
            section["blocks"].append({"type": "p", "html": inline(text), "say": say(text)})
        i += 1
    return unit


def main():
    units = [parse_unit(p) for p in sorted((ROOT / "content").glob("unit-*.md"))]
    for u in units:
        for s_n, s in enumerate(u["sections"], 1):
            s["id"] = f"u{u['n']}s{s_n}"
            for b_n, b in enumerate(s["blocks"], 1):
                b["id"] = f"{s['id']}b{b_n}"
    data = {"units": units}
    (ROOT / "data").mkdir(exist_ok=True)
    (ROOT / "data" / "notes.json").write_text(json.dumps(data, ensure_ascii=False), encoding="utf-8")
    (ROOT / "data" / "notes.js").write_text("window.PPM_DATA=" + json.dumps(data, ensure_ascii=False) + ";\n",
                                            encoding="utf-8")
    blocks = [b for u in units for s in u["sections"] for b in s["blocks"]]
    words = sum(len(b["say"].split()) for b in blocks)
    print(f"{len(units)} units, {sum(len(u['sections']) for u in units)} sections, {len(blocks)} blocks, "
          f"{words} spoken words (~{words / 150:.0f} min per voice)")


if __name__ == "__main__":
    main()
