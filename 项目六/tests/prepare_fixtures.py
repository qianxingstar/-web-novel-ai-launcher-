# -*- coding: utf-8 -*-
"""生成项目六功能测试所需的输入夹具。

产物（项目六/fixtures）：
  测试稿件-原稿.docx   正常 docx，用于格式调整与文档转换
  测试稿件-原稿.pdf    正常 pdf，用于“格式调整上传 pdf”的输入校验用例
  超大文档.docx        11MB，用于边界值用例（超过 10MB 限制）
"""
import os
import random

from docx import Document
from docx.shared import Pt

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
FIX = os.path.join(ROOT, "fixtures")
os.makedirs(FIX, exist_ok=True)

DOCX = os.path.join(FIX, "测试稿件-原稿.docx")
PDF = os.path.join(FIX, "测试稿件-原稿.pdf")
BIG = os.path.join(FIX, "超大文档.docx")


def build_docx():
    doc = Document()
    doc.add_heading("第三章 剑试江南", level=1)
    doc.add_paragraph(
        "张三右手握着青云剑，站在临江客栈的门口，雨水顺着剑鞘往下淌。"
    )
    doc.add_paragraph(
        "他今年二十五岁，身高八尺，性子刚正，说话直来直去，从不绕弯子。"
    )
    doc.add_paragraph(
        "全真剑法讲究以静制动，张三在雨里站了半炷香，衣角湿透也不曾动一下。"
    )
    doc.add_paragraph(
        "远处传来马蹄声，他抬手按在剑柄上，指节微微发白。"
    )
    p = doc.add_paragraph()
    run = p.add_run("以上为测试样稿，仅用于排版与转换功能验证。")
    run.font.size = Pt(14)
    doc.save(DOCX)
    return DOCX


def build_pdf():
    """最小可用 PDF（单页，仅一行文字），用于格式调整的非法类型输入。"""
    objects = [
        b"<< /Type /Catalog /Pages 2 0 R >>",
        b"<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
        b"<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] "
        b"/Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>",
        b"<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
    ]
    stream = b"BT /F1 18 Tf 72 760 Td (Test PDF for validation case) Tj ET"
    objects.append(
        b"<< /Length " + str(len(stream)).encode() + b" >>\nstream\n" + stream + b"\nendstream"
    )

    out = bytearray(b"%PDF-1.4\n")
    offsets = [0]
    for i, body in enumerate(objects, start=1):
        offsets.append(len(out))
        out += f"{i} 0 obj\n".encode() + body + b"\nendobj\n"
    xref_pos = len(out)
    out += f"xref\n0 {len(objects) + 1}\n".encode()
    out += b"0000000000 65535 f \n"
    for off in offsets[1:]:
        out += f"{off:010d} 00000 n \n".encode()
    out += (
        f"trailer\n<< /Size {len(objects) + 1} /Root 1 0 R >>\nstartxref\n{xref_pos}\n%%EOF\n"
    ).encode()
    with open(PDF, "wb") as f:
        f.write(bytes(out))
    return PDF


def build_big():
    """11MB 文件（扩展名 docx）：文件大小校验发生在解析之前，因此内容无需是合法 docx。"""
    size = 11 * 1024 * 1024
    with open(BIG, "wb") as f:
        f.write(b"PK\x03\x04")
        chunk = bytes(random.getrandbits(8) for _ in range(64 * 1024))
        written = 4
        while written < size:
            n = min(len(chunk), size - written)
            f.write(chunk[:n])
            written += n
    return BIG


if __name__ == "__main__":
    for fn in (build_docx, build_pdf, build_big):
        p = fn()
        print(f"created: {p}  ({os.path.getsize(p)} bytes)")
