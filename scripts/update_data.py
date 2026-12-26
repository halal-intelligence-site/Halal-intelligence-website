import json
from datetime import datetime, timezone
from pathlib import Path
from scripts.common import write_json, normalize_record
from scripts.review import is_reviewed_record

DATA_PATH = "data/index.json"
PENDING_PATH = "data/pending-review.json"
REPORT_PATH = "data/import-report.json"

COUNTRY_CC = {
    "united arab emirates":"AE","uae":"AE","malaysia":"MY","saudi arabia":"SA","singapore":"SG",
    "thailand":"TH","indonesia":"ID","kazakhstan":"KZ","netherlands":"NL","morocco":"MA",
    "turkiye":"TR","turkey":"TR","united states":"US","usa":"US","united kingdom":"GB","uk":"GB",
}


def dedup(records):
    """Coalesce identical observations only; never infer shared body identity."""
    seen, output = set(), []
    for record in records:
        if not record.get("name"):
            continue
        identity = json.dumps({k: v for k, v in record.items() if k != "retrievedAt"},
                              sort_keys=True, ensure_ascii=False)
        if identity not in seen:
            seen.add(identity)
            output.append(record)
    return output


def source_gac():
    from scripts.adapter_html_table import parse_html_table
    return parse_html_table("https://gac.org.sa/accredited-bodies/", acc_tag="GAC",
                            selector=None, country_cc_map=COUNTRY_CC)


def source_eiac():
    from scripts.adapter_html_table import parse_html_table
    return parse_html_table("https://eiac.gov.ae/directory", acc_tag="EIAC",
                            selector=None, country_cc_map=COUNTRY_CC)


def source_muis():
    from scripts.adapter_html_table import parse_html_table
    return parse_html_table("https://www.muis.gov.sg/halal/fhcb/", acc_tag="MUIS",
                            selector=None, country_cc_map=COUNTRY_CC)


def source_hak():
    from scripts.adapter_html_table import parse_html_table
    return parse_html_table("https://english.hak.gov.tr/accredited-hcabs", acc_tag="HAK",
                            selector=None, country_cc_map=COUNTRY_CC)


def source_sfda_pdf():
    from scripts.adapter_pdf_list import parse_pdf_directory
    return parse_pdf_directory("https://sfda.gov.sa/sites/default/files/2020-08/sfda-halal.pdf",
                               acc_tag="SFDA")


def read_rows(path):
    if not Path(path).exists():
        return []
    rows = json.loads(Path(path).read_text(encoding="utf-8"))
    if not isinstance(rows, list) or not all(isinstance(row, dict) for row in rows):
        raise ValueError("Invalid row dataset: " + str(path))
    return rows


def build():
    discovered, failures = [], []
    for source in (source_gac, source_eiac, source_muis, source_hak, source_sfda_pdf):
        try:
            rows = source()
            if not isinstance(rows, list) or not rows:
                raise ValueError("No candidate rows returned; source requires review")
            normalized = []
            for row in rows:
                if not isinstance(row, dict) or not isinstance(row.get("name"), str):
                    raise ValueError("Invalid source row")
                # A fetch cannot confer evidence-review approval or verification dates.
                row = {**row, "reviewStatus": "pending", "lastVerified": None}
                row.pop("reviewedBy", None)
                normalized.append(normalize_record(row))
            discovered.extend(normalized)
        except Exception as error:
            failures.append({"source": source.__name__, "error": str(error)})
            print("WARN:", source.__name__, "failed:", error)

    if not discovered:
        raise RuntimeError("No source returned candidates; existing datasets were left unchanged")

    existing = read_rows(DATA_PATH)
    approved = [row for row in existing if is_reviewed_record(row)]
    pending = dedup(read_rows(PENDING_PATH) +
                    [row for row in existing if not is_reviewed_record(row)] + discovered)
    # Save candidates/report before changing the public dataset.
    write_json(PENDING_PATH, pending)
    write_json(REPORT_PATH, {"retrievedAt": datetime.now(timezone.utc).isoformat(),
                            "candidateRows": len(discovered), "pendingReviewRows": len(pending),
                            "reviewedRows": len(approved), "sourceFailures": failures})
    write_json(DATA_PATH, approved)
    print(f"Retained {len(approved)} reviewed rows; {len(pending)} candidates await review")


if __name__ == "__main__":
    build()
