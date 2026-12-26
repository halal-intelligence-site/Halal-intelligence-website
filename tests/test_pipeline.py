import json
import tempfile
import unittest
from contextlib import ExitStack
from pathlib import Path
from unittest.mock import patch

from scripts.common import normalize_record, write_json
from scripts.review import is_reviewed_record
from scripts import update_data as pipeline


def fixture(**changes):
    return {"name": "Synthetic Body", "country": "India", "accs": ["Authority A"],
            "scopes": ["Food"], "status": "Suspended", "reviewStatus": "approved",
            "reviewedBy": "Local test reviewer", "lastVerified": "2026-12-25",
            "evidence": "https://authority.example/record/1", **changes}


class PipelineTests(unittest.TestCase):
    def test_fetch_is_not_verification_or_accreditation(self):
        record = normalize_record({"name": "Synthetic row"})
        self.assertEqual(record["status"], "Unknown")
        self.assertIsNone(record["lastVerified"])
        self.assertEqual(record["reviewStatus"], "pending")
        self.assertTrue(record["retrievedAt"])

    def test_exact_dedup_retains_country_authority_scope_and_status_conflicts(self):
        a = fixture()
        records = [a, {**a}, fixture(country="Indonesia"), fixture(accs=["Authority B"]),
                   fixture(scopes=["Cosmetics"]), fixture(status="Withdrawn")]
        self.assertEqual(len(pipeline.dedup(records)), 5)

    def test_review_requires_valid_evidence_and_metadata(self):
        self.assertTrue(is_reviewed_record(fixture()))
        for changes in [{"reviewStatus": "pending"}, {"reviewedBy": ""},
                        {"lastVerified": "2026-02-30"}, {"evidence": "javascript:alert(1)"},
                        {"evidence": "https://name:password@example.com"}, {"scopes": []},
                        {"country": ""}, {"accs": []}]:
            self.assertFalse(is_reviewed_record(fixture(**changes)), changes)

    def run_build(self, root, sources):
        with ExitStack() as stack:
            for key, path in [("DATA_PATH", "index.json"), ("PENDING_PATH", "pending.json"),
                              ("REPORT_PATH", "report.json")]:
                stack.enter_context(patch.object(pipeline, key, str(root / path)))
            for name, result in zip(["source_gac", "source_eiac", "source_muis", "source_hak", "source_sfda_pdf"], sources):
                if isinstance(result, Exception):
                    mock = stack.enter_context(patch.object(pipeline, name, side_effect=result))
                else:
                    mock = stack.enter_context(patch.object(pipeline, name, return_value=result))
                mock.__name__ = name
            pipeline.build()

    def test_candidates_never_self_approve_and_reviewed_rows_survive(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            approved = fixture()
            unreviewed = {"name": "Page heading", "accs": ["Authority B"]}
            (root / "index.json").write_text(json.dumps([approved, unreviewed]))
            self.run_build(root, [[fixture(name="Untrusted source approval")], [], [], [], []])
            self.assertEqual(json.loads((root / "index.json").read_text()), [approved])
            pending = json.loads((root / "pending.json").read_text())
            candidate = next(row for row in pending if row["name"] == "Untrusted source approval")
            self.assertEqual(candidate["reviewStatus"], "pending")
            self.assertIsNone(candidate["lastVerified"])
            self.assertNotIn("reviewedBy", candidate)
            self.assertIn(unreviewed, pending)
            self.assertEqual(len(json.loads((root / "report.json").read_text())["sourceFailures"]), 4)

    def test_all_source_failures_preserve_existing_files_byte_for_byte(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            originals = {"index.json": json.dumps([fixture()]), "pending.json": "[]", "report.json": "{}"}
            for name, content in originals.items():
                (root / name).write_text(content)
            with self.assertRaisesRegex(RuntimeError, "left unchanged"):
                self.run_build(root, [RuntimeError("offline")] * 5)
            for name, content in originals.items():
                self.assertEqual((root / name).read_text(), content)

    def test_invalid_existing_data_is_not_overwritten(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            (root / "index.json").write_text('{broken')
            with self.assertRaises(json.JSONDecodeError):
                self.run_build(root, [[fixture()], [], [], [], []])
            self.assertEqual((root / "index.json").read_text(), '{broken')
            self.assertFalse((root / "pending.json").exists())

    def test_atomic_write_failure_does_not_truncate_destination(self):
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "rows.json"
            path.write_text('["original"]')
            with patch("scripts.common.os.replace", side_effect=OSError("failed")):
                with self.assertRaises(OSError):
                    write_json(str(path), [{"name": "replacement"}])
            self.assertEqual(path.read_text(), '["original"]')
            self.assertEqual(list(Path(directory).iterdir()), [path])


if __name__ == '__main__':
    unittest.main()
