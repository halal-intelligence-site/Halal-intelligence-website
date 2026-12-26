"""Evidence gate shared by reviewed-directory import and local validation."""
from datetime import date
from urllib.parse import urlparse


def is_reviewed_record(record):
    if not isinstance(record, dict):
        return False
    text = lambda key: record.get(key) if isinstance(record.get(key), str) else ""
    try:
        value = text("lastVerified")
        valid_date = len(value) == 10 and date.fromisoformat(value).isoformat() == value
        url = urlparse(text("evidence"))
        valid_url = url.scheme in ("https", "http") and bool(url.hostname) and not url.username and not url.password
    except (ValueError, TypeError):
        return False
    return (
        record.get("reviewStatus") == "approved"
        and bool(text("reviewedBy").strip())
        and bool(text("name").strip())
        and bool(text("country").strip())
        and valid_date and valid_url
        and isinstance(record.get("accs"), list)
        and any(isinstance(v, str) and v.strip() for v in record["accs"])
        and isinstance(record.get("scopes"), list)
        and any(isinstance(v, str) and v.strip() for v in record["scopes"])
    )
