"""PDF 转 DOCX 脚本 - 由 Next.js Route Handler 通过子进程调用。

用法:
  python pdf_to_docx.py <input_pdf> <output_docx>
"""
import sys
import os


def main() -> int:
    if len(sys.argv) != 3:
        print("Usage: pdf_to_docx.py <input_pdf> <output_docx>", file=sys.stderr)
        return 2

    input_path = sys.argv[1]
    output_path = sys.argv[2]

    if not os.path.isfile(input_path):
        print(f"Input file not found: {input_path}", file=sys.stderr)
        return 3

    try:
        from pdf2docx import Converter
    except ImportError:
        print("pdf2docx not installed. Run: pip install pdf2docx", file=sys.stderr)
        return 4

    os.makedirs(os.path.dirname(output_path), exist_ok=True)

    cv = Converter(input_path)
    cv.convert(output_path, start=0, end=None)
    cv.close()

    print(f"OK: {output_path}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
