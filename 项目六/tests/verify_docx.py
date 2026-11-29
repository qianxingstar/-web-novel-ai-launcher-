# -*- coding: utf-8 -*-
"""校验格式调整产物的实际排版参数（供 run_tests.mjs 调用）。

用法：python verify_docx.py <docx路径> <期望字号磅> <期望行距倍数>
输出：一行 JSON，含实际字体、字号、行距、对齐与是否匹配。
"""
import json
import sys

from docx import Document
from docx.enum.text import WD_ALIGN_PARAGRAPH


def main():
    path = sys.argv[1]
    expect_size = float(sys.argv[2]) if len(sys.argv) > 2 else 12.0
    expect_line = float(sys.argv[3]) if len(sys.argv) > 3 else 1.5

    doc = Document(path)
    paras = [p for p in doc.paragraphs if p.text.strip()]
    sizes = []
    fonts = []
    lines = []
    aligns = []
    for p in paras:
        for r in p.runs:
            if not r.text.strip():
                continue
            if r.font.size is not None:
                sizes.append(round(r.font.size.pt, 2))
            if r.font.name:
                fonts.append(r.font.name)
        pf = p.paragraph_format
        if pf.line_spacing is not None:
            lines.append(round(float(pf.line_spacing), 2))
        aligns.append(str(pf.alignment) if pf.alignment is not None else "None")

    result = {
        "paragraphs": len(paras),
        "size_samples": sorted(set(sizes)),
        "font_samples": sorted(set(fonts)),
        "line_spacing_samples": sorted(set(lines)),
        "align_samples": sorted(set(aligns)),
        "size_ok": all(abs(s - expect_size) < 0.01 for s in sizes) and len(sizes) > 0,
        "line_ok": all(abs(l - expect_line) < 0.01 for l in lines) and len(lines) > 0,
    }
    result["ok"] = bool(result["size_ok"] and result["line_ok"])
    print(json.dumps(result, ensure_ascii=False))


if __name__ == "__main__":
    main()
