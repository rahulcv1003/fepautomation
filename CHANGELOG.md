# Changelog

## 1.0.6 — 25 December 2026

### New
- **Customize this page:** see every field on the page and choose built-in behaviour, your own value, a generated value, or leave it alone.
- **Flows:** build a list of steps (fill, click, wait, built-in autofill) and run it from the panel or from a button you add to the page.
- **Share:** export your saved fields and flows, and import a colleague's. Imported items start turned off.
- **Requests:** open and change your saved cURL templates from Customize this page. They are never included in an export.
- Pause all customizations without deleting them, and stop a run midway.
- Finance autofill selects a different loan applicant and an available relationship, then generates a fresh name, mobile, PAN, and email on each run.

### Removed
- The Custom Field Builder dialog. Customize this page replaces it, your saved fields keep working, and **All saved fields** lists every one, including those for other pages.

### Improved
- Autofill reports how many fields it handled. Problems stay on screen until dismissed.
- Production requests are marked in red before sending.
- Larger text and buttons, stronger contrast, clearer request field names, and search in saved fields.
- The launcher remembers where you put it. Reset it in Settings.
- Escape or a click outside no longer discards text you typed in a dialog.

### Fixed
- Pre and Post Installation no longer report success when the server returns an error page or an empty reply. Advance payment no longer reports success for a web page.
- Site Survey uses the updated default request and the correct API host in each environment, and its failures are no longer shown as successful.
- Clicking an installation or survey button again while its request is running no longer sends it twice.
- Proposal autofill now clicks the Flat Roof card itself.
- Saving a value for one of several fields with the same label no longer leaves the others empty.
- A saved field that is not on the current page no longer stops the fields after it.
- A saved radio choice is no longer overwritten by the built-in one.
- The login code is no longer written to the browser console.

## 1.0.5 — 1 November 2026

- Generate PO pages now highlight Non Finance, while Fill Lead stays neutral.
- Cleaner Other cURLS rows, responsive editors, and a Crumble link below Settings.

- Added separate Save for future runs and Review & send now actions to every Other cURLS editor. One-time sending shows the environment, resolved payload, editable page values, and HTTP response without changing the saved configuration.

- Updated Post Installation to the supplied payload, including media metadata and customer details; switched its GraphQL endpoint to each environment’s FEP API host while keeping project IDs and capacity dynamic.

- Updated Pre Installation defaults to the supplied October payload, dates, customer details, acknowledgement timestamp, and seven media items; routed it to each environment’s FEP API host.
- Other cURLS import now ignores browser-managed headers from copied browser cURLs.

- Added Fill QC Form beside the installation buttons, with dynamic project IDs, environment routing, and saved QC payload edits under Other cURLS.

- Restored direct Pay Advance Payment using the current project, advance amount, invoice ID, and environment.
- Moved the manual payment editor into Settings, with an option to save edits for future one-click payments.
- Added saved request templates for advance payments, surveys, and pre/post-installation actions. Supports value editing, cURL import, JSON replacement, placeholders, and reset.
- Added an occasional Crumble suggestion with a 14-day cooldown and permanent opt-out.

## 1.0.4 — 27 October 2026

This release consolidates the recent development builds into version **1.0.4** for Chrome distribution.

### Interface

- Compact graphite icon launcher and matching toolbar icons.
- Smaller tool panel with pointer and keyboard resizing, remembered dimensions, and a reset gesture.
- Consistent neutral controls, responsive dialogs, visible keyboard focus, and reduced-motion support.
- Custom Field Builder and Feedback & feature requests grouped under Settings.
- Expanded in-extension What’s New covering the complete release.

### Custom fields

- Click a field to save its value for a page pattern and environment.
- Edit, test, disable, enable, and delete rules.
- Apply custom values at their step in autofill, before dependent fields.
- Insert new custom fields before the next built-in field below them in page order.
- Support text, numbers, email, textarea, native dates, single-select dropdowns, checkboxes, and radio options.
- Fix numeric normalization, exact dropdown selection, delayed options, and controlled-input rerenders.
- Stop autofill with an explanation when a custom override cannot be applied.

### Payments

- Editable payment console from the launcher and Pay Advance Payment button.
- Supplied sample payload prefilled, with automatic JSON type handling and reset-to-sample.
- Postman cURL import, including JSON comments, and edited cURL export.
- Explicit UAT, QA, staging, and production API destinations.
- Payload review before submission, HTTP status, response body, and elapsed time.
- Duplicate in-flight protection and no automatic retry on an uncertain outcome.
- In-memory drafts and responses; optional credentials are not persisted to extension storage.

### Feedback and distribution

- Structured GitHub bug, feature, and feedback form with maintainer assignment.
- Installation guide, privacy and permissions documentation, screenshots, and release packaging.
- Runtime-only download ZIP with a SHA-256 checksum.

## 1.0.3 and earlier

Core FEP autofill workflows for leads, proposals, POs, document-related actions, surveys, installation forms, and OTP assistance. Detailed historical release notes were not maintained in this repository.
