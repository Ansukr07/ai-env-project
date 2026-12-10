from __future__ import annotations

import base64
import ipaddress
import re
import socket
from dataclasses import dataclass, field
from io import BytesIO
from typing import Iterable
from urllib.parse import urljoin, urlparse

import httpx
from bs4 import BeautifulSoup
from pypdf import PdfReader
from pypdf.errors import PdfReadError

EICAR_SIGNATURE = b"X5O!P%@AP[4\\PZX54(P^)7CC)7}$EICAR-STANDARD-ANTIVIRUS-TEST-FILE!$H+H*"
PDF_ACTIVE_MARKERS = (b"/JavaScript", b"/JS", b"/Launch", b"/OpenAction", b"/EmbeddedFile", b"/AA")
ALLOWED_PDF_MIME = {"application/pdf", "application/x-pdf"}
ALLOWED_TEXT_MIME = {"text/plain", "text/markdown", "text/x-markdown", "application/octet-stream"}
MAX_REDIRECTS = 4


class UploadValidationError(ValueError):
    pass


class ExtractionError(ValueError):
    pass


@dataclass
class ScanResult:
    clean: bool
    findings: list[str] = field(default_factory=list)
    scanner: str = "heuristic"


@dataclass
class ExtractedDocument:
    text: str
    pages: int = 1
    source_url: str | None = None
    language: str = "en"


def decode_base64(content_base64: str) -> bytes:
    try:
        return base64.b64decode(content_base64, validate=True)
    except Exception as exc:
        raise UploadValidationError("content_base64 is not valid base64.") from exc


def validate_upload(
    *,
    kind: str,
    filename: str | None,
    mime_type: str | None,
    size_bytes: int,
    max_bytes: int,
) -> None:
    if size_bytes <= 0:
        raise UploadValidationError("The upload is empty.")
    if size_bytes > max_bytes:
        raise UploadValidationError(f"The upload exceeds the {max_bytes} byte limit.")
    lower_name = (filename or "").lower()
    mime = (mime_type or "").lower()
    if kind == "pdf":
        if not (lower_name.endswith(".pdf") or mime in ALLOWED_PDF_MIME):
            raise UploadValidationError("PDF uploads must be PDF files.")
    elif kind == "text":
        if not (lower_name.endswith((".txt", ".md", ".markdown")) or mime in ALLOWED_TEXT_MIME):
            raise UploadValidationError("Text uploads must be .txt or .md files.")
    elif kind == "url":
        if not (filename or "").lower().startswith("https://"):
            raise UploadValidationError("URL uploads must use HTTPS.")
    else:
        raise UploadValidationError(f"Unsupported upload kind: {kind}")
    if lower_name.endswith((".exe", ".dll", ".bat", ".cmd", ".ps1", ".js", ".vbs", ".scr", ".msi")):
        raise UploadValidationError("Executable uploads are not allowed.")


def scan_bytes(content: bytes, *, filename: str | None = None, clamav_host: str | None = None, clamav_port: int = 3310) -> ScanResult:
    findings: list[str] = []
    scanner = "heuristic"
    if EICAR_SIGNATURE in content:
        findings.append("EICAR antivirus test signature detected.")
    if (filename or "").lower().endswith(".pdf") and any(marker in content for marker in PDF_ACTIVE_MARKERS):
        findings.append("PDF contains active content or embedded files.")
    if clamav_host:
        scanner = "clamav+heuristic"
        try:
            import clamd

            client = clamd.ClamdNetworkSocket(host=clamav_host, port=clamav_port)
            result = client.instream(BytesIO(content))
            verdict = result.get("stream", ("ERROR", "No verdict")) if isinstance(result, dict) else ("ERROR", str(result))
            if verdict[0] == "FOUND":
                findings.append(f"ClamAV detected: {verdict[1]}")
        except ImportError:
            findings.append("ClamAV configured but the clamd package is not installed; heuristic scan used.")
        except Exception as exc:
            findings.append(f"ClamAV scan failed: {type(exc).__name__}; heuristic scan used.")
    return ScanResult(clean=not findings, findings=findings, scanner=scanner)


def extract_pdf(content: bytes, *, ocr_enabled: bool = False) -> ExtractedDocument:
    try:
        reader = PdfReader(BytesIO(content))
    except PdfReadError as exc:
        raise ExtractionError("The PDF is corrupt or unreadable.") from exc
    if reader.is_encrypted:
        raise ExtractionError("Encrypted PDFs are not accepted.")
    pages: list[str] = []
    try:
        for page in reader.pages:
            pages.append(page.extract_text() or "")
    except Exception as exc:
        raise ExtractionError("The PDF text layer could not be read.") from exc
    if ocr_enabled:
        for index, page_text in enumerate(pages):
            if len(page_text.strip()) < 50:
                pages[index] = _ocr_pdf_page(content, index + 1) or page_text
    text = "\n\n".join(pages).strip()
    if not text.strip():
        raise ExtractionError("The PDF has no extractable text layer. Enable OCR or upload a text file.")
    return ExtractedDocument(text=text, pages=len(pages))


def _ocr_pdf_page(content: bytes, page_number: int) -> str:
    try:
        import pytesseract
        from pdf2image import convert_from_bytes
    except ImportError as exc:
        raise ExtractionError("OCR is enabled but pytesseract/pdf2image are not installed.") from exc
    try:
        images = convert_from_bytes(content, first_page=page_number, last_page=page_number)
        return "\n".join(pytesseract.image_to_string(image) for image in images).strip()
    except Exception as exc:
        raise ExtractionError(f"OCR could not read PDF page {page_number}.") from exc


def extract_text(content: bytes) -> ExtractedDocument:
    try:
        text = content.decode("utf-8")
    except UnicodeDecodeError:
        text = content.decode("utf-8", errors="replace")
    if not text.strip():
        raise ExtractionError("The text upload is empty.")
    return ExtractedDocument(text=text, pages=1)


def _is_public_ip(value: str) -> bool:
    ip = ipaddress.ip_address(value)
    return not (
        ip.is_private
        or ip.is_loopback
        or ip.is_link_local
        or ip.is_multicast
        or ip.is_reserved
        or ip.is_unspecified
    )


def _validate_url(url: str) -> None:
    parsed = urlparse(url)
    if parsed.scheme != "https":
        raise UploadValidationError("Only HTTPS URLs are allowed.")
    if not parsed.hostname:
        raise UploadValidationError("The URL has no hostname.")
    if parsed.username or parsed.password:
        raise UploadValidationError("URLs with embedded credentials are not allowed.")
    if parsed.port not in (None, 443, 8443):
        raise UploadValidationError("Only standard HTTPS ports are allowed.")
    host = parsed.hostname.lower()
    if host in {"localhost", "metadata.google.internal"} or host.endswith((".local", ".internal")):
        raise UploadValidationError("Private or metadata hostnames are not allowed.")
    try:
        addresses = socket.getaddrinfo(host, parsed.port or 443, type=socket.SOCK_STREAM)
    except socket.gaierror as exc:
        raise UploadValidationError("The URL hostname could not be resolved.") from exc
    for address in addresses:
        if not _is_public_ip(address[4][0]):
            raise UploadValidationError("The URL resolves to a private or reserved address.")


def fetch_url_text(url: str, *, max_bytes: int = 10 * 1024 * 1024, timeout: float = 20.0) -> ExtractedDocument:
    current = url
    with httpx.Client(follow_redirects=False, timeout=timeout, headers={"User-Agent": "EcoGyaanAI/0.1"}) as client:
        for _ in range(MAX_REDIRECTS + 1):
            _validate_url(current)
            response = client.get(current)
            if 300 <= response.status_code < 400 and response.headers.get("location"):
                current = urljoin(current, response.headers["location"])
                continue
            response.raise_for_status()
            content_type = response.headers.get("content-type", "").split(";")[0].strip().lower()
            if content_type not in {"text/html", "application/xhtml+xml", "text/plain"}:
                raise UploadValidationError(f"Unsupported URL content type: {content_type or 'unknown'}.")
            content = response.content
            if len(content) > max_bytes:
                raise UploadValidationError(f"The URL content exceeds the {max_bytes} byte limit.")
            break
        else:
            raise UploadValidationError("Too many redirects.")
    if content_type in {"text/html", "application/xhtml+xml"}:
        text = strip_html_scripts(content)
    else:
        text = content.decode("utf-8", errors="replace")
    if not text.strip():
        raise ExtractionError("The URL contained no readable text.")
    return ExtractedDocument(text=text, pages=1, source_url=current)


def strip_html_scripts(content: bytes | str) -> str:
    soup = BeautifulSoup(content, "html.parser")
    for tag in soup(["script", "style", "noscript", "iframe", "object", "embed", "form"]):
        tag.decompose()
    return soup.get_text("\n", strip=True)


def clean_text(text: str) -> str:
    text = text.replace("\x00", " ")
    text = re.sub(r"[\x01-\x08\x0b\x0c\x0e-\x1f]", " ", text)
    text = text.replace("\r\n", "\n").replace("\r", "\n")
    lines = [line.rstrip() for line in text.split("\n")]
    normalized_counts: dict[str, int] = {}
    for line in lines:
        normalized = " ".join(line.lower().split())
        if 0 < len(normalized) <= 100:
            normalized_counts[normalized] = normalized_counts.get(normalized, 0) + 1
    cleaned: list[str] = []
    for line in lines:
        stripped = line.strip()
        if not stripped:
            cleaned.append("")
            continue
        if re.fullmatch(r"(page\s*)?\d+(\s*/\s*\d+)?", stripped, flags=re.IGNORECASE):
            continue
        normalized = " ".join(stripped.lower().split())
        if len(normalized) <= 100 and normalized_counts.get(normalized, 0) > 3:
            continue
        cleaned.append(stripped)
    text = "\n".join(cleaned)
    text = re.sub(r"\n{3,}", "\n\n", text)
    return text.strip()


def detect_language(text: str) -> str:
    if len(text.strip()) < 20:
        return "en"
    try:
        from langdetect import DetectorFactory, detect

        DetectorFactory.seed = 0
        return detect(text[:5000])
    except Exception:
        return "en"


def extract_document(
    *,
    kind: str,
    content: bytes | None = None,
    url: str | None = None,
    ocr_enabled: bool = False,
    max_bytes: int = 10 * 1024 * 1024,
) -> ExtractedDocument:
    if kind == "pdf":
        if content is None:
            raise UploadValidationError("PDF content is missing.")
        return extract_pdf(content, ocr_enabled=ocr_enabled)
    if kind == "text":
        if content is None:
            raise UploadValidationError("Text content is missing.")
        return extract_text(content)
    if kind == "url":
        if not url:
            raise UploadValidationError("URL is missing.")
        return fetch_url_text(url, max_bytes=max_bytes)
    raise UploadValidationError(f"Unsupported upload kind: {kind}")
