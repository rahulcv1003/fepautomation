<p align="center"><img src="docs/assets/hero.svg" alt="FEP Master Autofill Suite" width="100%"></p>

<p align="center">
  <a href="https://github.com/rahulcv1003/fepautomation/releases/latest">Download</a> ·
  <a href="CHANGELOG.md">What's new</a> ·
  <a href="https://github.com/rahulcv1003/fepautomation/issues/new?template=bug_report.yml">Feedback</a> ·
  <a href="https://rahulcv1003.github.io/portfolio/#projects">Portfolio</a>
</p>

# FEP Master Autofill Suite

A Chrome extension that takes the repetitive typing out of FEP. Fill leads, proposals, and purchase orders in one click, change what autofill does on any page, and build your own click-to-run flows. No code needed.

You need access to FEP to use it.

## Install

1. Download the extension ZIP from [Releases](https://github.com/rahulcv1003/fepautomation/releases/latest) and extract it into a folder you plan to keep.
2. Open `chrome://extensions` and turn on **Developer mode**.
3. Choose **Load unpacked** and select the extracted folder (the one with `manifest.json`).
4. Open a supported FEP page and click the small dark launcher.

**To update:** replace the files in that folder, click **Reload** on the extension card, then refresh FEP. Your saved fields and flows are kept. Uninstalling the extension deletes them.

## What it does

| In the panel | What happens |
|---|---|
| **Fill Lead** | Fills the open Add Lead form. |
| **Auto Fill Details** | Fills the form on the current page. On Generate PO this becomes **Finance** and **Non Finance**. |
| **My flows** | Runs the flows you built for this page. |
| **Customize this page** | Opens the page builder. |
| **Settings** | Payments, saved requests, your name, activity, and feedback. |

Project pages also get buttons for documents, site survey, installation, QC, and advance payment. These send data to FEP, so check which environment you are in first.

## Customize this page

![The page builder open beside a form, with a dropdown field being customized](docs/assets/builder-fields.png)

The **Fields** tab lists every field on the page. Click one and choose what should happen:

| Choice | Result |
|---|---|
| **Built-in behaviour** | Autofill works as it always has. |
| **My value** | Your value is used every time. |
| **Generate / Choose for me** | A new test name, mobile, email, PAN, number, date, or text on every run. For dropdowns: the first, last, or a random option. |
| **Leave it alone** | Autofill skips the field. |

Your choice is applied when autofill reaches that field, so fields that depend on it load correctly. **Try it now** fills one field without saving, and **Pause customizations** brings back the built-in behaviour without deleting anything. **All saved fields** lists every field you saved, including those for other pages, so you can edit, turn off, or delete them.

## Build a flow

![A flow with three steps: run the built-in autofill, fill a field, and click a tab](docs/assets/builder-flow.png)

A flow is a list of steps that run in order: **fill a field**, **click something**, **wait**, or **run the built-in autofill**. Start it from the panel or from a button you place on the page.

- Flows run only when you click them. **Stop** ends one after the current step.
- If a step fails, the flow stops there and tells you which step and why.
- On production, a flow that clicks buttons or runs the built-in autofill asks you to confirm first.

## Change the cURL requests

The **Requests** tab lists the requests behind the survey, pre and post installation, QC, and advance payment buttons. Edit the values, or paste a cURL to replace one, then save it for future runs. The page buttons use your saved version. Opening a request here sends nothing until you review it.

## Share your setup

The **Share** tab exports your setup as a file and imports a colleague's. Imported items arrive turned off and never replace yours. An export contains the values you saved, so check it before sharing. Requests are left out, because they can contain access keys.

### Limits

Multi-select dropdowns, file uploads, password fields, and read-only date pickers cannot be customized. A flow stays on the page it was made for, and a field may need to be picked again if FEP changes its form.

## Privacy

Settings, saved fields, and flows stay in your browser. There is no analytics or tracking. See the [privacy notes](docs/PRIVACY.md) and [permissions](docs/PERMISSIONS.md).

## Development

Requires Node.js 22 or newer.

```sh
npm ci
npx playwright install chromium
npm run check     # syntax, versions, manifest, and icons
npm test          # browser tests on simulated pages; nothing is sent to FEP
npm run package   # builds the ZIP in release/
```

The repository root can also be loaded directly with **Load unpacked**.

| Path | Contents |
|---|---|
| `content.js`, `ui.css` | Built-in autofill, page buttons, and the tools panel |
| `custom-tools.js` | Saved fields, element picker, and the shared fill engine |
| `builder.js` | Page builder, flows, and import/export |
| `payment-tools.js`, `request-tools.js`, `request-defaults.js` | Payment editor and saved requests |
| `background.js`, `interceptor.js`, `otp-listener.js` | Payment relay and login OTP help |
| `tests/`, `scripts/`, `docs/` | Tests, packaging, and documentation |

More: [architecture](docs/ARCHITECTURE.md) · [releasing](docs/RELEASE.md) · [contributing](CONTRIBUTING.md) · [changelog](CHANGELOG.md)

Maintained by [@rahulcv1003](https://github.com/rahulcv1003). The source is available to read; no open-source license has been assigned.
