# Halal Intelligence directory

This repository contains a static directory and a source-discovery pipeline. It is separate from the Halal Verify Intelligence Replit application; it does not implement certificate upload or OCR.

## Current data limitation

The existing `data/index.json` contains 23 unreviewed parser outputs, including unrelated laboratory/inspection listings, navigation headings and application stages. None has an explicit evidence-review approval. The corrected page excludes these from reviewed HCB results and explains the absence of reviewed data. Missing data is not a finding of non-recognition. Do not launch this branch as a populated verification service.

## Evidence review

New parser output goes to `data/pending-review.json`, never directly to approved directory results. Existing reviewed rows remain in `data/index.json`; failed source fetches cannot erase them. Automated retrieval records `retrievedAt` separately from human/evidence review in `lastVerified`.

A reviewed row requires `reviewStatus: "approved"`, a nonempty `reviewedBy`, an actual ISO calendar date in `lastVerified`, an HTTP(S) authority evidence link without credentials, the body's name and country, and nonempty `accs` and `scopes` arrays. An administrator must verify the body's identity, branch, authority relationship, scope, current status and evidence before approving. The structural gate is not an authenticity assessment. Authority-specific recognition and accreditation types, validity/suspension history, source-specific parsers, and an administration interface still need implementation.

Rows from different authorities, countries, scopes or statuses are not fuzzily merged. Conflicting rows remain separate for review.

## Local checks

Run `python3 -m unittest discover -s tests -p 'test_*.py'` and `node --test tests/directory.test.cjs`. These use synthetic local fixtures and make no network calls or production writes.

For local viewing, run `python3 -m http.server 8080` from this directory. The page reads `data/index.json`, supports country/authority/status/scope filters and text search, and displays source links for reviewed records. Dataset errors show a retry control rather than an empty result.

The legacy root `main.js` and `index.json` are not loaded by `index.html`. The root dataset contains demonstration entries and must not be used as a fallback or represented as verified data.
