#!/usr/bin/env python3
"""Check the brand data. Exit code 1 when any row breaks a rule.

Usage: python3 scripts/validate.py [--data-dir public/data] [--schema-dir schema]

Rules:
  * every row matches its schema (schema/*.schema.json);
  * every brand and every company has at least one https source;
  * ids are unique; a brand points to a company and a category that exist;
  * every company is used by at least one brand;
  * dates are real dates and not in the future; `as_of` is not later than `last_checked`.

It also lists rows due for recheck (last_checked older than 180 days). That is a note, not an error:
rows are rechecked every 6 months.

Only the Python standard library is used, so it runs anywhere without installing anything.
"""
import argparse
import datetime
import json
import os
import re
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
TYPES = {"string": str, "array": list, "object": dict}
RECHECK_DAYS = 180


def load(path, errors):
    try:
        with open(path, encoding="utf-8") as handle:
            return json.load(handle)
    except FileNotFoundError:
        errors.append("%s: file not found" % path)
    except json.JSONDecodeError as exc:
        errors.append("%s: not valid JSON (line %d: %s)" % (path, exc.lineno, exc.msg))
    return None


def check_value(value, rule, where, errors):
    """Check one value against the small part of JSON Schema that the schemas here use."""
    expected = TYPES.get(rule.get("type"))
    if expected and not isinstance(value, expected):
        errors.append("%s: must be a %s" % (where, rule["type"]))
        return
    if isinstance(value, str):
        if "enum" in rule and value not in rule["enum"]:
            errors.append("%s: '%s' is not one of %s" % (where, value, ", ".join(rule["enum"])))
        if "minLength" in rule and len(value.strip()) < rule["minLength"]:
            errors.append("%s: is empty or too short" % where)
        if "pattern" in rule and not re.search(rule["pattern"], value):
            errors.append("%s: '%s' does not match %s" % (where, value, rule["pattern"]))
    if isinstance(value, list):
        if len(value) < rule.get("minItems", 0):
            errors.append("%s: needs at least %d item(s)" % (where, rule["minItems"]))
        if rule.get("uniqueItems") and len(set(map(str, value))) != len(value):
            errors.append("%s: has a repeated item" % where)
        for index, item in enumerate(value):
            check_value(item, rule.get("items", {}), "%s[%d]" % (where, index), errors)


def check_row(row, schema, where, errors):
    if not isinstance(row, dict):
        errors.append("%s: must be an object" % where)
        return
    props = schema["properties"]
    for key in schema.get("required", []):
        if key not in row:
            if key == "sources":
                errors.append("%s: has no source. Every row needs at least one https source link" % where)
            else:
                errors.append("%s: missing '%s'" % (where, key))
    for key, value in row.items():
        if key not in props:
            errors.append("%s: unknown field '%s'" % (where, key))
            continue
        check_value(value, props[key], "%s.%s" % (where, key), errors)


def parse_day(row, key, where, today, errors):
    """Return the date in row[key], or None. Adds an error for an impossible or future date."""
    text = row.get(key)
    if not isinstance(text, str) or not re.fullmatch(r"\d{4}-\d{2}-\d{2}", text):
        return None
    try:
        day = datetime.date.fromisoformat(text)
    except ValueError:
        errors.append("%s.%s: '%s' is not a real date" % (where, key, text))
        return None
    if day > today + datetime.timedelta(days=1):
        errors.append("%s.%s: '%s' is in the future" % (where, key, text))
        return None
    return day


def check_date(row, where, today, errors):
    checked = parse_day(row, "last_checked", where, today, errors)
    as_of = parse_day(row, "as_of", where, today, errors)
    if checked and as_of and as_of > checked:
        errors.append("%s.as_of: '%s' is later than last_checked '%s'" % (where, row["as_of"], row["last_checked"]))


def due_for_recheck(rows, today, days=RECHECK_DAYS):
    """Ids of rows whose last_checked is more than `days` days before `today`."""
    due = []
    for row in rows:
        if not isinstance(row, dict) or not isinstance(row.get("last_checked"), str):
            continue
        try:
            day = datetime.date.fromisoformat(row["last_checked"])
        except ValueError:
            continue
        if (today - day).days > days:
            due.append(row.get("id", "?"))
    return due


def unique_ids(rows, label, errors):
    seen = {}
    for index, row in enumerate(rows):
        if not isinstance(row, dict) or not isinstance(row.get("id"), str):
            continue
        if row["id"] in seen:
            errors.append("%s[%d]: id '%s' is already used by row %d" % (label, index, row["id"], seen[row["id"]]))
        seen[row["id"]] = index
    return seen


def validate(data_dir, schema_dir, today=None):
    """Return (errors, summary). `errors` is empty when the data is good."""
    today = today or datetime.date.today()
    errors = []
    names = ("brand", "company", "category")
    schemas = {n: load(os.path.join(schema_dir, n + ".schema.json"), errors) for n in names}
    brands = load(os.path.join(data_dir, "brands.json"), errors)
    companies = load(os.path.join(data_dir, "companies.json"), errors)
    categories = load(os.path.join(data_dir, "categories.json"), errors)
    if errors:
        return errors, {}
    for label, rows in (("brands", brands), ("companies", companies), ("categories", categories)):
        if not isinstance(rows, list):
            errors.append("%s.json: must be a list of rows" % label)
    if errors:
        return errors, {}

    for index, row in enumerate(categories):
        check_row(row, schemas["category"], "categories[%d]" % index, errors)
    for index, row in enumerate(companies):
        where = "companies[%d] (%s)" % (index, row.get("id", "?") if isinstance(row, dict) else "?")
        check_row(row, schemas["company"], where, errors)
        if isinstance(row, dict):
            check_date(row, where, today, errors)
    for index, row in enumerate(brands):
        where = "brands[%d] (%s)" % (index, row.get("id", "?") if isinstance(row, dict) else "?")
        check_row(row, schemas["brand"], where, errors)
        if isinstance(row, dict):
            check_date(row, where, today, errors)

    category_ids = unique_ids(categories, "categories", errors)
    company_ids = unique_ids(companies, "companies", errors)
    unique_ids(brands, "brands", errors)

    used = set()
    for index, row in enumerate(brands):
        if not isinstance(row, dict):
            continue
        where = "brands[%d] (%s)" % (index, row.get("id", "?"))
        company = row.get("company")
        if isinstance(company, str):
            used.add(company)
            if company not in company_ids:
                errors.append("%s.company: '%s' is not in companies.json" % (where, company))
        category = row.get("category")
        if isinstance(category, str) and category not in category_ids:
            errors.append("%s.category: '%s' is not in categories.json" % (where, category))
    for company in sorted(set(company_ids) - used):
        errors.append("companies (%s): no brand uses this company; remove it or add its brand" % company)

    summary = {
        "brands": len(brands),
        "companies": len(companies),
        "categories": len(categories),
        "due": due_for_recheck(companies, today) + due_for_recheck(brands, today),
    }
    return errors, summary


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    parser.add_argument("--data-dir", default=os.path.join(ROOT, "public", "data"))
    parser.add_argument("--schema-dir", default=os.path.join(ROOT, "schema"))
    args = parser.parse_args(argv)
    errors, summary = validate(args.data_dir, args.schema_dir)
    if errors:
        for line in errors:
            print("ERROR " + line)
        print("\n%d problem(s). Fix them and run this again." % len(errors))
        return 1
    print("OK: %(brands)d brands, %(companies)d companies, %(categories)d categories. Every row has a source." % summary)
    if summary["due"]:
        print("NOTE: %d row(s) not checked for more than %d days, due for recheck: %s"
              % (len(summary["due"]), RECHECK_DAYS, ", ".join(summary["due"])))
    return 0


if __name__ == "__main__":
    sys.exit(main())
