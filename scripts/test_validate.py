#!/usr/bin/env python3
"""Tests for scripts/validate.py. Run: python3 scripts/test_validate.py"""
import copy
import datetime
import json
import os
import sys
import tempfile
import unittest

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import validate  # noqa: E402

SCHEMA_DIR = os.path.join(os.path.dirname(HERE), "schema")
TODAY = datetime.date(2026, 11, 27)

GOOD = {
    "categories": [{"id": "dairy", "name": "Dairy", "group": "Food and drink"}],
    "companies": [{
        "id": "amul", "name": "Amul", "ownership": "indian", "hq": "Anand, Gujarat",
        "controlled_by": "Farmer cooperatives", "sources": ["https://en.wikipedia.org/wiki/Amul"],
        "last_checked": "2026-11-27",
    }],
    "brands": [{
        "id": "amul", "name": "Amul", "category": "dairy", "company": "amul", "made_in_india": "100",
        "sources": ["https://en.wikipedia.org/wiki/Amul"], "last_checked": "2026-11-27",
    }],
}


def run(data):
    with tempfile.TemporaryDirectory() as folder:
        for name, rows in data.items():
            with open(os.path.join(folder, name + ".json"), "w", encoding="utf-8") as handle:
                json.dump(rows, handle)
        errors, _ = validate.validate(folder, SCHEMA_DIR, today=TODAY)
        return errors


class ValidateTest(unittest.TestCase):
    def changed(self, table, **fields):
        data = copy.deepcopy(GOOD)
        for key, value in fields.items():
            if value is None:
                data[table][0].pop(key, None)
            else:
                data[table][0][key] = value
        return run(data)

    def assertFails(self, errors, text):
        self.assertTrue(any(text in line for line in errors), "expected '%s' in %s" % (text, errors))

    def test_good_data_passes(self):
        self.assertEqual(run(GOOD), [])

    def test_brand_without_sources_field_fails(self):
        self.assertFails(self.changed("brands", sources=None), "has no source")

    def test_brand_with_empty_sources_fails(self):
        self.assertFails(self.changed("brands", sources=[]), "needs at least 1 item")

    def test_company_without_source_fails(self):
        self.assertFails(self.changed("companies", sources=[]), "needs at least 1 item")

    def test_http_source_fails(self):
        self.assertFails(self.changed("brands", sources=["http://example.com/a"]), "does not match")

    def test_source_that_is_not_a_link_fails(self):
        self.assertFails(self.changed("brands", sources=["company website"]), "does not match")

    def test_unknown_company_fails(self):
        errors = self.changed("brands", company="nobody")
        self.assertFails(errors, "is not in companies.json")

    def test_unknown_category_fails(self):
        self.assertFails(self.changed("brands", category="toys"), "is not in categories.json")

    def test_bad_ownership_fails(self):
        self.assertFails(self.changed("companies", ownership="desi"), "is not one of")

    def test_bad_made_in_india_fails(self):
        self.assertFails(self.changed("brands", made_in_india="90"), "is not one of")

    def test_unknown_field_fails(self):
        self.assertFails(self.changed("brands", rating="5"), "unknown field")

    def test_future_date_fails(self):
        self.assertFails(self.changed("brands", last_checked="2027-01-01"), "in the future")

    def test_impossible_date_fails(self):
        self.assertFails(self.changed("brands", last_checked="2026-02-31"), "not a real date")

    def test_duplicate_id_fails(self):
        data = copy.deepcopy(GOOD)
        data["brands"].append(copy.deepcopy(data["brands"][0]))
        self.assertFails(run(data), "already used")

    def test_unused_company_fails(self):
        data = copy.deepcopy(GOOD)
        extra = copy.deepcopy(data["companies"][0])
        extra["id"] = "spare"
        data["companies"].append(extra)
        self.assertFails(run(data), "no brand uses this company")

    def test_as_of_date_passes(self):
        self.assertEqual(self.changed("companies", as_of="2026-09-30"), [])

    def test_impossible_as_of_fails(self):
        self.assertFails(self.changed("companies", as_of="2026-09-31"), "not a real date")

    def test_future_as_of_fails(self):
        self.assertFails(self.changed("brands", as_of="2027-01-01"), "in the future")

    def test_as_of_after_last_checked_fails(self):
        self.assertFails(self.changed("companies", as_of="2026-11-27", last_checked="2026-11-01"), "later than last_checked")

    def test_due_for_recheck_after_180_days(self):
        rows = [{"id": "old", "last_checked": "2026-05-30"}, {"id": "edge", "last_checked": "2026-05-31"},
                {"id": "new", "last_checked": "2026-11-27"}]
        self.assertEqual(validate.due_for_recheck(rows, TODAY), ["old"])

    def test_stale_rows_are_a_note_not_an_error(self):
        data = copy.deepcopy(GOOD)
        data["brands"][0]["last_checked"] = "2025-01-01"
        self.assertEqual(run(data), [])

    def test_broken_json_fails(self):
        with tempfile.TemporaryDirectory() as folder:
            for name in ("brands", "companies", "categories"):
                with open(os.path.join(folder, name + ".json"), "w", encoding="utf-8") as handle:
                    handle.write("[{" if name == "brands" else "[]")
            errors, _ = validate.validate(folder, SCHEMA_DIR, today=TODAY)
        self.assertFails(errors, "not valid JSON")


if __name__ == "__main__":
    unittest.main()
