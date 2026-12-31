"""Checks on uploaded Office files, before a library opens them."""

import zipfile

from .exceptions import DomainError

# an .xlsx is a zip: a few MB can unpack to gigabytes. The full register of every process unpacks to a few MB.
MAX_UNPACKED = 30 * 1024 * 1024
MAX_PARTS = 2000


def check_workbook(file_obj) -> None:
    """Refuse a workbook that would unpack to an unreasonable size (memory exhaustion)."""
    try:
        with zipfile.ZipFile(file_obj) as z:
            parts = z.infolist()
    except (zipfile.BadZipFile, ValueError, OSError) as exc:
        raise DomainError("This is not a readable .xlsx workbook.", code="bad_file") from exc
    finally:
        file_obj.seek(0)
    if len(parts) > MAX_PARTS or sum(p.file_size for p in parts) > MAX_UNPACKED:
        raise DomainError("The workbook holds far more data than the template needs. Remove the extra sheets and rows.", code="too_large")


def plain_text(ws, keep: tuple[str, ...] = ()) -> None:
    """
    Text typed by people stays text in an exported sheet: a name such as ``=HYPERLINK(…)`` must not run as a formula
    on the computer of whoever opens the file. ``keep`` = columns whose formulas are ours.
    """
    for row in ws.iter_rows():
        for c in row:
            if c.data_type == "f" and c.column_letter not in keep:
                c.data_type = "s"
                c.quotePrefix = True
