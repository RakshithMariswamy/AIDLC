"""Best-effort text extraction from uploaded business requirement documents (any format)."""
import csv
import io
import re
import zipfile
from xml.etree import ElementTree as ET

MAX_BYTES = 20 * 1024 * 1024
MAX_CHARS = 200_000


def _xml_text(data: bytes) -> str:
    root = ET.fromstring(data)
    out = []
    for el in root.iter():
        tag = el.tag.rsplit("}", 1)[-1]
        if tag in ("p", "tr", "br", "row"):
            out.append("\n")
        elif tag in ("t", "v") and el.text:
            out.append(el.text + (" " if tag == "v" else ""))
    return re.sub(r"\n\s*\n+", "\n", "".join(out)).strip()


def _office(raw: bytes, ext: str) -> str:
    with zipfile.ZipFile(io.BytesIO(raw)) as z:
        names = z.namelist()
        if ext == "docx":
            parts = ["word/document.xml"]
        elif ext == "pptx":
            parts = sorted((n for n in names if re.fullmatch(r"ppt/slides/slide\d+\.xml", n)),
                           key=lambda n: int(re.findall(r"\d+", n)[0]))
        else:  # xlsx
            parts = [n for n in ("xl/sharedStrings.xml",) if n in names]
        return "\n\n".join(_xml_text(z.read(n)) for n in parts if n in names)


def _pdf(raw: bytes) -> str:
    try:
        from pypdf import PdfReader
    except ImportError:
        return "[PDF text extraction needs the 'pypdf' package: pip install pypdf]"
    return "\n\n".join((pg.extract_text() or "") for pg in PdfReader(io.BytesIO(raw)).pages)


def _decode(raw: bytes) -> str:
    for enc in ("utf-8-sig", "utf-16", "cp1252"):
        try:
            return raw.decode(enc)
        except (UnicodeError, ValueError):
            continue
    return raw.decode("utf-8", errors="replace")


def extract_text(filename: str, raw: bytes) -> str:
    ext = filename.rsplit(".", 1)[-1].lower() if "." in filename else ""
    try:
        if ext in ("docx", "pptx", "xlsx"):
            text = _office(raw, ext)
        elif ext == "pdf":
            text = _pdf(raw)
        elif ext in ("html", "htm", "xml"):
            text = re.sub(r"<[^>]+>", " ", _decode(raw))
        elif ext == "csv":
            text = "\n".join(" | ".join(r) for r in csv.reader(io.StringIO(_decode(raw))))
        elif b"\x00" in raw[:2048] and ext not in ("txt", "md", ""):
            text = f"[Binary file '{filename}': text could not be extracted. Convert to docx, pdf or txt.]"
        else:
            text = _decode(raw)
    except Exception as e:
        text = f"[Could not read '{filename}': {e}]"
    return text.strip()[:MAX_CHARS]
