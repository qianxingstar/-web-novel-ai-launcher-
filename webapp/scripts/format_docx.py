"""docx 格式调整脚本 - 由 Next.js Route Handler 通过子进程调用。

用法:
  python format_docx.py <input_path> <output_path> <font_name> <font_size> <line_spacing> <alignment>

参数:
  input_path   原始 docx 文件路径
  output_path  输出 docx 文件路径
  font_name    字体名称 (如 "宋体" / "微软雅黑" / "Times New Roman")
  font_size    字号 (磅值, 整数)
  line_spacing 行距倍数 (如 1.5 / 2.0)
  alignment    对齐方式: left / center / right / justify
"""
import sys
import os
from docx import Document
from docx.shared import Pt
from docx.enum.text import WD_ALIGN_PARAGRAPH

ALIGN_MAP = {
    "left": WD_ALIGN_PARAGRAPH.LEFT,
    "center": WD_ALIGN_PARAGRAPH.CENTER,
    "right": WD_ALIGN_PARAGRAPH.RIGHT,
    "justify": WD_ALIGN_PARAGRAPH.JUSTIFY,
}

EASTASIA_NS = "{http://schemas.openxmlformats.org/wordprocessingml/2006/main}eastAsia"


def apply_font_to_run(run, font_name: str, font_size: int) -> None:
    run.font.name = font_name
    run.font.size = Pt(font_size)
    # 设置东亚字体（中文）
    rPr = run._element.get_or_add_rPr()
    rFonts = rPr.get_or_add_rFonts()
    rFonts.set(EASTASIA_NS, font_name)
    rFonts.set("{http://schemas.openxmlformats.org/wordprocessingml/2006/main}ascii", font_name)
    rFonts.set("{http://schemas.openxmlformats.org/wordprocessingml/2006/main}hAnsi", font_name)


def format_paragraph(para, font_name: str, font_size: int, line_spacing: float, alignment) -> None:
    para.alignment = alignment
    pf = para.paragraph_format
    pf.line_spacing = line_spacing
    pf.space_before = Pt(0)
    pf.space_after = Pt(0)
    for run in para.runs:
        apply_font_to_run(run, font_name, font_size)


def main() -> int:
    if len(sys.argv) != 7:
        print("Usage: format_docx.py <input> <output> <font_name> <font_size> <line_spacing> <alignment>", file=sys.stderr)
        return 2

    input_path = sys.argv[1]
    output_path = sys.argv[2]
    font_name = sys.argv[3]
    try:
        font_size = int(sys.argv[4])
    except ValueError:
        print(f"Invalid font_size: {sys.argv[4]}", file=sys.stderr)
        return 2
    try:
        line_spacing = float(sys.argv[5])
    except ValueError:
        print(f"Invalid line_spacing: {sys.argv[5]}", file=sys.stderr)
        return 2
    alignment = ALIGN_MAP.get(sys.argv[6], WD_ALIGN_PARAGRAPH.LEFT)

    if not os.path.isfile(input_path):
        print(f"Input file not found: {input_path}", file=sys.stderr)
        return 3

    doc = Document(input_path)

    for para in doc.paragraphs:
        format_paragraph(para, font_name, font_size, line_spacing, alignment)

    for table in doc.tables:
        for row in table.rows:
            for cell in row.cells:
                for para in cell.paragraphs:
                    format_paragraph(para, font_name, font_size, line_spacing, alignment)

    os.makedirs(os.path.dirname(output_path), exist_ok=True)
    doc.save(output_path)
    print(f"OK: {output_path}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
