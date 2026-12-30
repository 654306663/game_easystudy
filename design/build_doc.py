"""Build the Xingya Island design document (DOCX) from structured Markdown.

The document is assembled in two passes so the table of contents can carry
accurate page numbers derived from the rendered PDF.
"""

from __future__ import annotations

import argparse
import json
import re
import sys
from datetime import datetime
from pathlib import Path

from docx import Document
from docx.enum.section import WD_SECTION
from docx.enum.table import WD_ALIGN_VERTICAL, WD_TABLE_ALIGNMENT
from docx.enum.text import WD_ALIGN_PARAGRAPH, WD_TAB_ALIGNMENT, WD_TAB_LEADER
from docx.opc.constants import RELATIONSHIP_TYPE as RT
from docx.oxml import OxmlElement
from docx.oxml.ns import qn
from docx.shared import Cm, Pt, RGBColor


ROOT = Path(__file__).resolve().parent
CONTENT = ROOT / "content"
ASSETS = ROOT / "assets"
WORKSPACE = ROOT.parent
OUT_DEFAULT = WORKSPACE / "星芽岛_小学生娱乐学习平台_设计文档_v1.0.docx"

BODY_FONT = "微软雅黑"
CODE_FONT = "Consolas"

PINE = "123B3A"
PINE_MID = "2E6258"
INK = "173B37"
TEXT = "253733"
MUTED = "657A74"
CORAL = "E8795A"
CORAL_DEEP = "C25B43"
GOLD = "D9A23A"
GOLD_DEEP = "B78628"
BLUE_DEEP = "2F709E"
GREEN_DEEP = "397A53"
LINE = "D9E2DA"
LIGHT_LINE = "E5EAE3"
MINT_SOFT = "F0F7F2"
MINT_ALT = "F8FBF8"
CARD = "FFFEFA"
CREAM = "FBF7EF"

BODY_W = 16.6  # cm, usable width


def rgb(hex_color: str) -> RGBColor:
    return RGBColor.from_string(hex_color)


# ---------------------------------------------------------------------------
# XML / docx helpers
# ---------------------------------------------------------------------------


PPR_SUCCESSORS_BORDER = [
    "w:shd", "w:tabs", "w:suppressAutoHyphens", "w:kinsoku", "w:wordWrap",
    "w:overflowPunct", "w:topLinePunct", "w:autoSpaceDE", "w:autoSpaceDN",
    "w:bidi", "w:adjustRightInd", "w:snapToGrid", "w:spacing", "w:ind",
    "w:contextualSpacing", "w:mirrorIndents", "w:suppressOverlap", "w:jc",
    "w:textDirection", "w:textAlignment", "w:textboxTightWrap",
    "w:outlineLvl", "w:divId", "w:cnfStyle", "w:rPr", "w:sectPr", "w:pPrChange",
]


def add_bottom_border(p, color: str = CORAL, size: int = 12, space: int = 6) -> None:
    pPr = p._p.get_or_add_pPr()
    pBdr = OxmlElement("w:pBdr")
    bottom = OxmlElement("w:bottom")
    bottom.set(qn("w:val"), "single")
    bottom.set(qn("w:sz"), str(size))
    bottom.set(qn("w:space"), str(space))
    bottom.set(qn("w:color"), color)
    pBdr.append(bottom)
    pPr.insert_element_before(pBdr, *PPR_SUCCESSORS_BORDER)


def add_top_border(p, color: str = LIGHT_LINE, size: int = 4, space: int = 4) -> None:
    pPr = p._p.get_or_add_pPr()
    pBdr = OxmlElement("w:pBdr")
    top = OxmlElement("w:top")
    top.set(qn("w:val"), "single")
    top.set(qn("w:sz"), str(size))
    top.set(qn("w:space"), str(space))
    top.set(qn("w:color"), color)
    pBdr.append(top)
    pPr.insert_element_before(pBdr, *PPR_SUCCESSORS_BORDER)


def set_run_font(run, size: float, color: str | None = None, bold: bool = False,
                 italic: bool = False, font: str = BODY_FONT) -> None:
    run.font.name = font
    rPr = run._element.get_or_add_rPr()
    rFonts = rPr.find(qn("w:rFonts"))
    if rFonts is None:
        rFonts = OxmlElement("w:rFonts")
        rPr.insert(0, rFonts)
    rFonts.set(qn("w:ascii"), font)
    rFonts.set(qn("w:hAnsi"), font)
    rFonts.set(qn("w:eastAsia"), BODY_FONT if font == CODE_FONT else font)
    rFonts.set(qn("w:cs"), font)
    run.font.size = Pt(size)
    run.bold = bold
    run.italic = italic
    if color:
        run.font.color.rgb = rgb(color)


def add_hyperlink(paragraph, text: str, url: str, size: float, bold: bool = False) -> None:
    part = paragraph.part
    r_id = part.relate_to(url, RT.HYPERLINK, is_external=True)
    hyperlink = OxmlElement("w:hyperlink")
    hyperlink.set(qn("r:id"), r_id)

    new_run = OxmlElement("w:r")
    rPr = OxmlElement("w:rPr")
    rFonts = OxmlElement("w:rFonts")
    rFonts.set(qn("w:ascii"), BODY_FONT)
    rFonts.set(qn("w:hAnsi"), BODY_FONT)
    rFonts.set(qn("w:eastAsia"), BODY_FONT)
    rFonts.set(qn("w:cs"), BODY_FONT)
    rPr.append(rFonts)
    if bold:
        rPr.append(OxmlElement("w:b"))
    color = OxmlElement("w:color")
    color.set(qn("w:val"), BLUE_DEEP)
    rPr.append(color)
    sz = OxmlElement("w:sz")
    sz.set(qn("w:val"), str(int(round(size * 2))))
    rPr.append(sz)
    szcs = OxmlElement("w:szCs")
    szcs.set(qn("w:val"), str(int(round(size * 2))))
    rPr.append(szcs)
    u = OxmlElement("w:u")
    u.set(qn("w:val"), "single")
    rPr.append(u)
    new_run.append(rPr)
    t = OxmlElement("w:t")
    t.set(qn("xml:space"), "preserve")
    t.text = text
    new_run.append(t)
    hyperlink.append(new_run)
    paragraph._p.append(hyperlink)


INLINE_RE = re.compile(r"(\*\*.+?\*\*|`[^`]+`|\[[^\]]+\]\([^)]+\))")


def add_inline(paragraph, text: str, size: float = 10, color: str = TEXT,
               bold: bool = False, italic: bool = False, font: str = BODY_FONT) -> None:
    for tok in INLINE_RE.split(text):
        if not tok:
            continue
        if tok.startswith("**") and tok.endswith("**") and len(tok) >= 4:
            add_inline(paragraph, tok[2:-2], size=size, color=color, bold=True, italic=italic, font=font)
        elif tok.startswith("`") and tok.endswith("`") and len(tok) >= 2:
            run = paragraph.add_run(tok[1:-1])
            set_run_font(run, max(size - 0.6, 7.0), color=PINE_MID, bold=bold, italic=False, font=CODE_FONT)
        elif tok.startswith("[") and "](" in tok and tok.endswith(")"):
            m = re.match(r"^\[([^\]]+)\]\(([^)]+)\)$", tok)
            if m:
                add_hyperlink(paragraph, m.group(1), m.group(2), size, bold)
            else:
                run = paragraph.add_run(tok)
                set_run_font(run, size, color=color, bold=bold, italic=italic, font=font)
        else:
            run = paragraph.add_run(tok)
            set_run_font(run, size, color=color, bold=bold, italic=italic, font=font)


def fmt_para(p, align=WD_ALIGN_PARAGRAPH.LEFT, before: float = 0, after: float = 0,
             line: float = 1.2, first: float = 0, left: float = 0,
             keep_next: bool = False, keep_together: bool = False,
             page_break_before: bool = False, right: float = 0) -> None:
    pf = p.paragraph_format
    pf.alignment = align
    pf.space_before = Pt(before)
    pf.space_after = Pt(after)
    pf.line_spacing = line
    pf.first_line_indent = Pt(first)
    pf.left_indent = Cm(left)
    pf.right_indent = Cm(right)
    pf.keep_with_next = keep_next
    pf.keep_together = keep_together
    pf.page_break_before = page_break_before
    pf.widow_control = True


def add_page_field(paragraph, placeholder: str = "1") -> None:
    run = paragraph.add_run()
    fld = OxmlElement("w:fldChar")
    fld.set(qn("w:fldCharType"), "begin")
    run._r.append(fld)
    run = paragraph.add_run()
    instr = OxmlElement("w:instrText")
    instr.set(qn("xml:space"), "preserve")
    instr.text = " PAGE "
    run._r.append(instr)
    run = paragraph.add_run()
    fld = OxmlElement("w:fldChar")
    fld.set(qn("w:fldCharType"), "separate")
    run._r.append(fld)
    run = paragraph.add_run(placeholder)
    set_run_font(run, 8, color=MUTED)
    run = paragraph.add_run()
    fld = OxmlElement("w:fldChar")
    fld.set(qn("w:fldCharType"), "end")
    run._r.append(fld)


def set_cell_shading(cell, color: str) -> None:
    tcPr = cell._tc.get_or_add_tcPr()
    shd = OxmlElement("w:shd")
    shd.set(qn("w:val"), "clear")
    shd.set(qn("w:color"), "auto")
    shd.set(qn("w:fill"), color)
    tcPr.insert_element_before(
        shd,
        "w:noWrap", "w:tcMar", "w:textDirection", "w:tcFitText",
        "w:vAlign", "w:hideMark", "w:headers", "w:cellIns",
        "w:cellDel", "w:cellMerge", "w:tcPrChange",
    )


def set_cell_margins(cell, top: int = 70, left: int = 110, bottom: int = 70, right: int = 110) -> None:
    tcPr = cell._tc.get_or_add_tcPr()
    old = tcPr.find(qn("w:tcMar"))
    if old is not None:
        tcPr.remove(old)
    tcMar = OxmlElement("w:tcMar")
    for name, val in (("top", top), ("left", left), ("bottom", bottom), ("right", right)):
        node = OxmlElement(f"w:{name}")
        node.set(qn("w:w"), str(val))
        node.set(qn("w:type"), "dxa")
        tcMar.append(node)
    tcPr.insert_element_before(
        tcMar,
        "w:textDirection", "w:tcFitText", "w:vAlign",
        "w:hideMark", "w:headers", "w:cellIns",
        "w:cellDel", "w:cellMerge", "w:tcPrChange",
    )


def set_table_borders(table, color: str = LINE, size: int = 4) -> None:
    tblPr = table._tbl.tblPr
    old = tblPr.find(qn("w:tblBorders"))
    if old is not None:
        tblPr.remove(old)
    borders = OxmlElement("w:tblBorders")
    for edge in ("top", "left", "bottom", "right", "insideH", "insideV"):
        el = OxmlElement(f"w:{edge}")
        el.set(qn("w:val"), "single")
        el.set(qn("w:sz"), str(size))
        el.set(qn("w:space"), "0")
        el.set(qn("w:color"), color)
        borders.append(el)
    tblPr.insert_element_before(
        borders,
        "w:shd", "w:tblLayout", "w:tblCellMar", "w:tblLook",
        "w:tblCaption", "w:tblDescription", "w:tblPrChange",
    )


def remove_table_borders(table) -> None:
    tblPr = table._tbl.tblPr
    old = tblPr.find(qn("w:tblBorders"))
    if old is not None:
        tblPr.remove(old)
    borders = OxmlElement("w:tblBorders")
    for edge in ("top", "left", "bottom", "right", "insideH", "insideV"):
        el = OxmlElement(f"w:{edge}")
        el.set(qn("w:val"), "nil")
        borders.append(el)
    tblPr.insert_element_before(
        borders,
        "w:shd", "w:tblLayout", "w:tblCellMar", "w:tblLook",
        "w:tblCaption", "w:tblDescription", "w:tblPrChange",
    )


def set_col_widths(table, widths_cm: list[float]) -> None:
    table.autofit = False
    table.alignment = WD_TABLE_ALIGNMENT.CENTER
    for i, w in enumerate(widths_cm):
        table.columns[i].width = Cm(w)
        for cell in table.columns[i].cells:
            cell.width = Cm(w)


def mark_header_row(row) -> None:
    trPr = row._tr.get_or_add_trPr()
    cant = OxmlElement("w:cantSplit")
    trPr.append(cant)
    head = OxmlElement("w:tblHeader")
    trPr.append(head)


def mark_row_cant_split(row) -> None:
    trPr = row._tr.get_or_add_trPr()
    trPr.append(OxmlElement("w:cantSplit"))


def add_spacer(doc, pts: float = 5) -> None:
    p = doc.add_paragraph()
    fmt_para(p, line=1.0, before=0, after=0)
    p.paragraph_format.line_spacing = Pt(pts)
    run = p.add_run("")
    set_run_font(run, 2)


def set_table_cell_text(cell, text: str, size: float, color: str = TEXT,
                        bold: bool = False) -> None:
    # Use <br> as an explicit paragraph break inside a cell.
    parts = re.split(r"<br\s*/?>", text)
    for idx, part in enumerate(parts):
        p = cell.paragraphs[0] if idx == 0 else cell.add_paragraph()
        fmt_para(p, before=0, after=0, line=1.18, first=0)
        add_inline(p, part, size=size, color=color, bold=bold)


def add_data_table(doc, header: list[str] | None, rows: list[list[str]],
                   widths_pct: list[int], font_size: float = 8.5,
                   first_col_bold: bool = True, repeat_header: bool = True,
                   header_fill: str = PINE) -> None:
    ncols = len(widths_pct)
    nrows = len(rows) + (1 if header else 0)
    table = doc.add_table(rows=nrows, cols=ncols)
    table.alignment = WD_TABLE_ALIGNMENT.CENTER
    table.autofit = False
    set_table_borders(table)
    widths = [BODY_W * w / sum(widths_pct) for w in widths_pct]
    set_col_widths(table, widths)

    row_offset = 0
    if header:
        hrow = table.rows[0]
        if repeat_header:
            mark_header_row(hrow)
        else:
            mark_row_cant_split(hrow)
        for c, text in enumerate(header):
            cell = hrow.cells[c]
            set_cell_shading(cell, header_fill)
            set_cell_margins(cell, top=85, bottom=85, left=110, right=110)
            set_table_cell_text(cell, text, font_size, color=CREAM, bold=True)
            cell.vertical_alignment = WD_ALIGN_VERTICAL.CENTER
        row_offset = 1
    for r_idx, row_data in enumerate(rows):
        row = table.rows[r_idx + row_offset]
        mark_row_cant_split(row)
        fill = MINT_ALT if (r_idx % 2 == 1) else CARD
        for c in range(ncols):
            cell = row.cells[c]
            set_cell_shading(cell, fill)
            set_cell_margins(cell, top=70, bottom=70, left=110, right=110)
            text = row_data[c] if c < len(row_data) else ""
            bold = first_col_bold and c == 0
            set_table_cell_text(cell, text, font_size, color=INK if bold else TEXT, bold=bold)
            cell.vertical_alignment = WD_ALIGN_VERTICAL.CENTER


def add_callout(doc, text: str) -> None:
    table = doc.add_table(rows=1, cols=2)
    table.alignment = WD_TABLE_ALIGNMENT.CENTER
    table.autofit = False
    remove_table_borders(table)
    set_col_widths(table, [0.16, BODY_W - 0.16])
    row = table.rows[0]
    mark_row_cant_split(row)
    accent, content = row.cells
    set_cell_shading(accent, PINE)
    set_cell_shading(content, MINT_SOFT)
    set_cell_margins(accent, top=0, bottom=0, left=0, right=0)
    set_cell_margins(content, top=110, bottom=110, left=190, right=170)
    accent.paragraphs[0].text = ""
    p = content.paragraphs[0]
    fmt_para(p, before=1, after=1, line=1.38, first=0)
    add_inline(p, text, size=9.5, color=INK)
    add_spacer(doc, 5)


def add_code_block(doc, lines: list[str]) -> None:
    table = doc.add_table(rows=1, cols=1)
    table.alignment = WD_TABLE_ALIGNMENT.CENTER
    table.autofit = False
    set_table_borders(table, color=LIGHT_LINE, size=4)
    set_col_widths(table, [BODY_W])
    cell = table.rows[0].cells[0]
    set_cell_shading(cell, "F5F7F2")
    set_cell_margins(cell, top=130, bottom=130, left=190, right=170)
    first = True
    for line in lines:
        p = cell.paragraphs[0] if first else cell.add_paragraph()
        first = False
        fmt_para(p, before=0, after=0, line=1.08, first=0)
        run = p.add_run(line if line else " ")
        set_run_font(run, 7.7, color=TEXT, font=CODE_FONT)
    add_spacer(doc, 5)


def add_heading(doc, level: int, text: str) -> None:
    style_name = f"Heading {level}"
    p = doc.add_paragraph(style=style_name)
    if level == 1:
        new_page = text.startswith("1 ") or text.startswith("附录 A")
        fmt_para(p, before=0 if new_page else 24, after=11, line=1.12,
                 keep_next=True, page_break_before=new_page)
        # split numbering / appendix prefix from title
        m = re.match(r"^(\d+)\s+(.*)$", text)
        ma = re.match(r"^(附录\s*[A-Z])\s+(.*)$", text)
        if m:
            prefix, title = m.group(1), m.group(2)
        elif ma:
            prefix, title = ma.group(1), ma.group(2)
        else:
            prefix, title = "", text
        if prefix:
            r = p.add_run(prefix + "  ")
            set_run_font(r, 21, color=CORAL, bold=True)
        r = p.add_run(title)
        set_run_font(r, 21, color=INK, bold=True)
        add_bottom_border(p, color=CORAL, size=14, space=8)
    elif level == 2:
        fmt_para(p, before=0 if text.startswith("A.2 ") else 15, after=5, line=1.18,
                 keep_next=True, page_break_before=text.startswith("A.2 "))
        m = re.match(r"^([A-Z0-9]+(?:\.[0-9]+)+)\s+(.*)$", text)
        if m:
            prefix, title = m.group(1), m.group(2)
            r = p.add_run(prefix + "  ")
            set_run_font(r, 14, color=PINE_MID, bold=True)
        else:
            title = text
        r = p.add_run(title)
        set_run_font(r, 14, color=INK, bold=True)
    else:
        fmt_para(p, before=10, after=3, line=1.2, keep_next=True)
        m = re.match(r"^([A-Z0-9]+(?:\.[0-9]+)+)\s+(.*)$", text)
        if m:
            prefix, title = m.group(1), m.group(2)
            r = p.add_run(prefix + "  ")
            set_run_font(r, 11, color=PINE_MID, bold=True)
        else:
            title = text
        r = p.add_run(title)
        set_run_font(r, 11, color=PINE_MID, bold=True)


def add_body_paragraph(doc, text: str) -> None:
    p = doc.add_paragraph()
    fmt_para(p, align=WD_ALIGN_PARAGRAPH.JUSTIFY, before=0, after=5.0, line=1.5, first=20)
    add_inline(p, text, size=10, color=TEXT)


def add_bullets(doc, items: list[str], ordered: bool = False) -> None:
    for i, item in enumerate(items, start=1):
        p = doc.add_paragraph()
        fmt_para(p, align=WD_ALIGN_PARAGRAPH.LEFT, before=0, after=2.5, line=1.42,
                 first=-12, left=0.65)
        prefix = f"{i}.　" if ordered else "•　"
        r = p.add_run(prefix)
        set_run_font(r, 10, color=CORAL_DEEP if not ordered else PINE_MID, bold=ordered)
        add_inline(p, item, size=10, color=TEXT)


def add_table_caption(doc, text: str) -> None:
    p = doc.add_paragraph()
    fmt_para(p, before=9, after=4, line=1.18, keep_next=True)
    add_inline(p, text, size=9, color=PINE, bold=True)


def add_figure(doc, rel_path: str, caption: str) -> None:
    path = ROOT / rel_path
    p = doc.add_paragraph()
    fmt_para(p, align=WD_ALIGN_PARAGRAPH.CENTER, before=8, after=3, line=1.0, keep_next=True)
    run = p.add_run()
    shape = run.add_picture(str(path), width=Cm(16.2))
    try:
        shape._inline.docPr.set("descr", caption)
    except Exception:
        pass
    cap = doc.add_paragraph()
    fmt_para(cap, align=WD_ALIGN_PARAGRAPH.CENTER, before=0, after=10, line=1.15, keep_next=False)
    add_inline(cap, caption, size=8.5, color=MUTED)


# ---------------------------------------------------------------------------
# Markdown parsing
# ---------------------------------------------------------------------------


def load_content():
    blocks = []
    headings = []
    files = sorted(CONTENT.glob("*.md"))
    if not files:
        raise FileNotFoundError(f"No content files in {CONTENT}")
    for path in files:
        lines = path.read_text(encoding="utf-8").splitlines()
        i = 0
        pending_widths = None
        while i < len(lines):
            raw = lines[i]
            s = raw.strip()
            if not s:
                i += 1
                continue
            if s.startswith("```"):
                lang = s[3:].strip()
                i += 1
                code = []
                while i < len(lines) and not lines[i].strip().startswith("```"):
                    code.append(lines[i].rstrip("\n"))
                    i += 1
                if i < len(lines):
                    i += 1
                blocks.append(("code", code))
                continue
            if s.startswith("[FIGURE:"):
                m = re.match(r"^\[FIGURE:\s*(.+?)\s*\|\s*(.+?)\]$", s)
                if not m:
                    raise ValueError(f"Bad figure directive: {s}")
                blocks.append(("figure", m.group(1).strip(), m.group(2).strip()))
                i += 1
                continue
            if s.startswith("<!--"):
                m = re.match(r"^<!--\s*widths:\s*([0-9,\s]+)\s*-->$", s)
                if m:
                    pending_widths = [int(x.strip()) for x in m.group(1).split(",") if x.strip()]
                i += 1
                continue
            if s.startswith("# "):
                text = s[2:].strip()
                blocks.append(("h1", text))
                headings.append((1, text))
                i += 1
                continue
            if s.startswith("## "):
                text = s[3:].strip()
                blocks.append(("h2", text))
                headings.append((2, text))
                i += 1
                continue
            if s.startswith("### "):
                blocks.append(("h3", s[4:].strip()))
                i += 1
                continue
            if s.startswith("|"):
                table_lines = []
                while i < len(lines) and lines[i].strip().startswith("|"):
                    table_lines.append(lines[i].strip())
                    i += 1
                parsed = []
                for tl in table_lines:
                    cells = [c.strip() for c in tl.strip().strip("|").split("|")]
                    if cells and all(re.match(r"^:?-{3,}:?$", c.replace(" ", "")) for c in cells):
                        continue
                    parsed.append(cells)
                if not parsed:
                    continue
                header = parsed[0]
                body = parsed[1:]
                ncols = len(header)
                body = [r[:ncols] + [""] * max(0, ncols - len(r)) for r in body]
                widths = pending_widths or [100 // ncols] * ncols
                pending_widths = None
                blocks.append(("table", header, body, widths))
                continue
            if s.startswith("> "):
                quote_lines = []
                while i < len(lines) and lines[i].strip().startswith("> "):
                    quote_lines.append(lines[i].strip()[2:].strip())
                    i += 1
                blocks.append(("callout", " ".join(quote_lines)))
                continue
            if s.startswith("- "):
                items = []
                while i < len(lines) and lines[i].strip().startswith("- "):
                    items.append(lines[i].strip()[2:].strip())
                    i += 1
                blocks.append(("bullets", items))
                continue
            if re.match(r"^\d+\.\s+", s):
                items = []
                while i < len(lines) and re.match(r"^\d+\.\s+", lines[i].strip()):
                    items.append(re.sub(r"^\d+\.\s+", "", lines[i].strip()))
                    i += 1
                blocks.append(("ordered", items))
                continue
            if re.match(r"^\*\*表\s+[0-9A-Z]+-\d+", s):
                blocks.append(("caption", s.strip("*").strip()))
                i += 1
                continue
            blocks.append(("p", s))
            i += 1
    return blocks, headings


# ---------------------------------------------------------------------------
# Document assembly
# ---------------------------------------------------------------------------


def configure_styles(doc) -> None:
    # Normal style
    normal = doc.styles["Normal"]
    normal.font.name = BODY_FONT
    normal.font.size = Pt(10)
    normal.font.color.rgb = rgb(TEXT)
    rPr = normal.element.get_or_add_rPr()
    rFonts = rPr.find(qn("w:rFonts"))
    if rFonts is None:
        rFonts = OxmlElement("w:rFonts")
        rPr.insert(0, rFonts)
    for attr in ("w:ascii", "w:hAnsi", "w:eastAsia", "w:cs"):
        rFonts.set(qn(attr), BODY_FONT)
    lang = OxmlElement("w:lang")
    lang.set(qn("w:val"), "en-US")
    lang.set(qn("w:eastAsia"), "zh-CN")
    rPr.append(lang)
    normal.paragraph_format.line_spacing = 1.5
    normal.paragraph_format.space_after = Pt(5)
    normal.paragraph_format.alignment = WD_ALIGN_PARAGRAPH.JUSTIFY

    for name, size, color in (("Heading 1", 21, INK), ("Heading 2", 14, INK), ("Heading 3", 11, PINE_MID)):
        st = doc.styles[name]
        st.font.name = BODY_FONT
        st.font.size = Pt(size)
        st.font.bold = True
        st.font.color.rgb = rgb(color)
        rPr = st.element.get_or_add_rPr()
        rFonts = rPr.find(qn("w:rFonts"))
        if rFonts is None:
            rFonts = OxmlElement("w:rFonts")
            rPr.insert(0, rFonts)
        for attr in ("w:ascii", "w:hAnsi", "w:eastAsia", "w:cs"):
            rFonts.set(qn(attr), BODY_FONT)
        st.paragraph_format.keep_with_next = True


def setup_header_footer(section) -> None:
    header = section.header
    header.is_linked_to_previous = False
    hp = header.paragraphs[0]
    hp.paragraph_format.tab_stops.add_tab_stop(Cm(BODY_W), WD_TAB_ALIGNMENT.RIGHT)
    fmt_para(hp, before=0, after=2, line=1.0)
    r = hp.add_run("●  ")
    set_run_font(r, 8, color=CORAL)
    r = hp.add_run("星芽岛 · 小学生娱乐学习平台")
    set_run_font(r, 8, color=PINE, bold=True)
    r = hp.add_run("\t产品与系统设计文档 · v1.0")
    set_run_font(r, 8, color=MUTED)
    add_bottom_border(hp, color=LINE, size=6, space=4)

    footer = section.footer
    footer.is_linked_to_previous = False
    fp = footer.paragraphs[0]
    fp.paragraph_format.tab_stops.add_tab_stop(Cm(BODY_W), WD_TAB_ALIGNMENT.RIGHT)
    fmt_para(fp, before=2, after=0, line=1.0)
    add_top_border(fp, color=LINE, size=4, space=4)
    r = fp.add_run("内部设计评审稿 · 2026.12")
    set_run_font(r, 7.5, color=MUTED)
    r = fp.add_run("\t第 ")
    set_run_font(r, 8, color=MUTED)
    add_page_field(fp, "00")
    r = fp.add_run(" 页")
    set_run_font(r, 8, color=MUTED)


def add_front_matter(doc) -> None:
    p = doc.add_paragraph()
    fmt_para(p, before=8, after=6, line=1.0)
    r = p.add_run("DESIGN DOCUMENT  /  V1.0  /  DEC 2026")
    set_run_font(r, 8.5, color=CORAL_DEEP, bold=True)

    p = doc.add_paragraph()
    fmt_para(p, before=4, after=2, line=1.1)
    r = p.add_run("星芽岛：小学生娱乐学习平台")
    set_run_font(r, 22, color=INK, bold=True)
    r = p.add_run("　产品与系统设计文档")
    set_run_font(r, 12, color=PINE_MID, bold=False)

    p = doc.add_paragraph()
    fmt_para(p, before=0, after=2, line=1.3)
    r = p.add_run("让每一次动手，都让知识发芽。")
    set_run_font(r, 10.5, color=MUTED)

    p = doc.add_paragraph()
    fmt_para(p, before=0, after=8, line=1.0)
    add_bottom_border(p, color=GOLD, size=10, space=2)

    # Document information table
    info_rows = [
        ("项目名称", "星芽岛 · 小学生娱乐学习平台（暂定名）"),
        ("文档版本", "v1.0（设计评审稿）"),
        ("日期", "2026 年 12 月 30 日"),
        ("适用对象", "产品、教研、3D 美术、前端、测试与运营"),
        ("需求依据", "HTML5；浏览器缓存进度；3D 场景与角色；3D 小游戏；无视频；输出体积约束"),
        ("范围摘要", "v1.0 可玩基线：1 个星芽广场 + 4 个学科场景 + 12 个玩法模板 × 3 关 = 36 关"),
    ]
    table = doc.add_table(rows=len(info_rows), cols=2)
    table.alignment = WD_TABLE_ALIGNMENT.CENTER
    table.autofit = False
    set_table_borders(table, color=LIGHT_LINE, size=4)
    set_col_widths(table, [3.2, 13.4])
    for i, (label, value) in enumerate(info_rows):
        row = table.rows[i]
        mark_row_cant_split(row)
        c0, c1 = row.cells
        set_cell_shading(c0, MINT_SOFT)
        set_cell_shading(c1, CARD)
        for c in (c0, c1):
            set_cell_margins(c, top=52, bottom=52, left=110, right=110)
        set_table_cell_text(c0, label, 8.3, color=PINE, bold=True)
        set_table_cell_text(c1, value, 8.3, color=TEXT)
        c0.vertical_alignment = WD_ALIGN_VERTICAL.CENTER
        c1.vertical_alignment = WD_ALIGN_VERTICAL.CENTER
    add_spacer(doc, 4)

    p = doc.add_paragraph()
    fmt_para(p, before=6, after=4, line=1.15, keep_next=True)
    r = p.add_run("先读：五条关键设计决策")
    set_run_font(r, 12, color=INK, bold=True)
    r = p.add_run("　它们决定了后面所有细节的取舍")
    set_run_font(r, 8.5, color=MUTED)

    decision_header = ["编号", "决策", "理由与边界"]
    decision_rows = [
        ["D1", "**交付形态：** 静态 HTML5 PWA，零后端；运行时 HTML5/CSS/JS + WebGL2；TypeScript 仅开发期使用", "同源静态部署；HTTPS 必需；资源缓存与学习数据严格分离"],
        ["D2", "**首版范围：** 1 个星芽广场 + 4 个学科场景 + 12 个 3D 玩法模板 × 3 关，共 36 关", "覆盖语文、数学、英语、科学三个学段；是跑通闭环的可玩基线，不是全教材覆盖"],
        ["D3", "**学习与保存：** 场景任务驱动；IndexedDB 原子保存 + 检查点 + 导出恢复", "进度不依赖登录；资源可重下、学习数据不自动清；浏览器清数据仍需导出备份"],
        ["D4", "**无视频：** 3D 演示、短语音与同步字幕替代视频", "无视频文件、播放器、流媒体或解码依赖；关键语音都有文字"],
        ["D5", "**体积即约束：** 首屏 ≤ 4.0 MiB；单科 ≤ 4.5 MiB；全量 ≤ 24.0 MiB；资源缓存 ≤ 32.0 MiB", "传输按 gzip、缓存/学习数据按实际/逻辑字节；CI 与运行时双重门禁；低多边形与按需内容包"],
    ]
    add_data_table(doc, decision_header, decision_rows, [8, 40, 52], font_size=8.2,
                   first_col_bold=True, repeat_header=False)
    add_spacer(doc, 2)

    p = doc.add_paragraph()
    fmt_para(p, before=3, after=0, line=1.35)
    r = p.add_run("阅读路径　")
    set_run_font(r, 8.5, color=PINE_MID, bold=True)
    r = p.add_run("第 1–2 章回答“为谁设计、学什么、怎么算学会”；第 3–4 章定义世界与玩法；第 5–7 章给出技术、存储与体积方案；第 8 章是验收、排期与待确认决策。")
    set_run_font(r, 8.5, color=MUTED)


def add_toc(doc, headings, page_map: dict) -> None:
    p = doc.add_paragraph()
    fmt_para(p, before=0, after=3, line=1.1, page_break_before=True)
    r = p.add_run("目录")
    set_run_font(r, 22, color=INK, bold=True)
    r = p.add_run("　CONTENTS")
    set_run_font(r, 8.5, color=CORAL_DEEP, bold=True)

    p = doc.add_paragraph()
    fmt_para(p, before=0, after=8, line=1.0)
    add_bottom_border(p, color=CORAL, size=12, space=5)

    for level, text in headings:
        page = page_map.get(text, "00") if page_map else "00"
        if isinstance(page, int):
            page = str(page)
        p = doc.add_paragraph()
        if level == 1:
            fmt_para(p, before=9, after=2.5, line=1.15, keep_together=True)
        else:
            fmt_para(p, before=0, after=1.5, line=1.16, left=0.48, keep_together=True)
        p.paragraph_format.tab_stops.add_tab_stop(Cm(BODY_W), WD_TAB_ALIGNMENT.RIGHT, WD_TAB_LEADER.DOTS)
        if level == 1:
            m = re.match(r"^(\d+)\s+(.*)$", text)
            ma = re.match(r"^(附录\s*[A-Z])\s+(.*)$", text)
            if m:
                prefix, title = m.group(1), m.group(2)
            elif ma:
                prefix, title = ma.group(1), ma.group(2)
            else:
                prefix, title = "", text
            if prefix:
                r = p.add_run(prefix + "  ")
                set_run_font(r, 10.5, color=CORAL_DEEP, bold=True)
            r = p.add_run(title)
            set_run_font(r, 10.5, color=INK, bold=True)
        else:
            m = re.match(r"^([A-Z0-9]+(?:\.[0-9]+)+)\s+(.*)$", text)
            if m:
                prefix, title = m.group(1), m.group(2)
                r = p.add_run(prefix + "  ")
                set_run_font(r, 9.5, color=PINE_MID, bold=True)
            else:
                title = text
            r = p.add_run(title)
            set_run_font(r, 9.5, color=TEXT)
        r = p.add_run("\t" + str(page))
        set_run_font(r, 10 if level == 1 else 9.5, color=MUTED, bold=(level == 1))


def build(toc_pages_path: str | None, out_path: str) -> None:
    blocks, headings = load_content()
    page_map = {}
    if toc_pages_path and Path(toc_pages_path).exists():
        page_map = json.loads(Path(toc_pages_path).read_text(encoding="utf-8"))

    doc = Document()
    configure_styles(doc)
    props = doc.core_properties
    props.title = "星芽岛：小学生娱乐学习平台 产品与系统设计文档"
    props.subject = "小学生寓教于乐 3D 学习平台设计文档（HTML5 / WebGL2 / 本地优先 / 无视频）"
    props.author = "星芽岛项目组"
    props.last_modified_by = "星芽岛项目组"
    props.keywords = "小学教育, 3D学习, HTML5, PWA, IndexedDB, 体积预算, 设计文档"
    props.comments = "v1.0 设计评审稿，2026-12-30"
    props.category = "产品与系统设计"
    props.created = datetime(2026, 12, 30, 10, 0, 0)
    props.modified = datetime(2026, 12, 30, 10, 0, 0)

    # Cover section
    cover_sec = doc.sections[0]
    cover_sec.page_width = Cm(21)
    cover_sec.page_height = Cm(29.7)
    cover_sec.left_margin = cover_sec.right_margin = Cm(0)
    cover_sec.top_margin = cover_sec.bottom_margin = Cm(0)
    cover_sec.header_distance = cover_sec.footer_distance = Cm(0)
    cover_p = doc.add_paragraph()
    fmt_para(cover_p, align=WD_ALIGN_PARAGRAPH.CENTER, before=0, after=0, line=1.0)
    cover_run = cover_p.add_run()
    shape = cover_run.add_picture(str(ASSETS / "cover.png"), width=Cm(21), height=Cm(29.7))
    try:
        shape._inline.docPr.set("descr", "星芽岛：小学生娱乐学习平台设计文档封面")
    except Exception:
        pass

    body_sec = doc.add_section(WD_SECTION.NEW_PAGE)
    body_sec.page_width = Cm(21)
    body_sec.page_height = Cm(29.7)
    body_sec.left_margin = Cm(2.2)
    body_sec.right_margin = Cm(2.2)
    body_sec.top_margin = Cm(2.1)
    body_sec.bottom_margin = Cm(2.0)
    body_sec.header_distance = Cm(1.0)
    body_sec.footer_distance = Cm(0.85)
    setup_header_footer(body_sec)

    add_front_matter(doc)
    add_toc(doc, headings, page_map)

    for block in blocks:
        kind = block[0]
        if kind in ("h1", "h2", "h3"):
            add_heading(doc, int(kind[1]), block[1])
        elif kind == "p":
            add_body_paragraph(doc, block[1])
        elif kind == "bullets":
            add_bullets(doc, block[1], ordered=False)
        elif kind == "ordered":
            add_bullets(doc, block[1], ordered=True)
        elif kind == "callout":
            add_callout(doc, block[1])
        elif kind == "code":
            add_code_block(doc, block[1])
        elif kind == "caption":
            add_table_caption(doc, block[1])
        elif kind == "table":
            _, header, rows, widths = block
            add_data_table(doc, header, rows, widths, font_size=8.4, first_col_bold=True)
            add_spacer(doc, 5)
        elif kind == "figure":
            add_figure(doc, block[1], block[2])
        else:
            raise ValueError(f"Unknown block: {kind}")

    out = Path(out_path)
    out.parent.mkdir(parents=True, exist_ok=True)
    doc.save(str(out))
    (ROOT / "headings.json").write_text(json.dumps(headings, ensure_ascii=False, indent=2), encoding="utf-8")
    print(f"Saved {out} ({out.stat().st_size / 1024 / 1024:.2f} MiB)")
    print(f"Headings: {len(headings)}; TOC page numbers: {'yes' if page_map else 'placeholders'}")


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--toc-pages", default=None, help="JSON mapping heading -> printed page number")
    ap.add_argument("--out", default=str(OUT_DEFAULT))
    args = ap.parse_args()
    build(args.toc_pages, args.out)


if __name__ == "__main__":
    main()
