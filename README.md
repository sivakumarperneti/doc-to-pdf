# Doc-to-PDF

A private, layout-preserving document conversion and PDF workspace.

## Features

- Converts `.doc`, `.docx`, and `.txt` files to PDF through LibreOffice
- Preserves margins, line spacing, page breaks, fonts, headers, and footers from the source when LibreOffice supports them
- PDF text annotations, highlights, markers, page navigation, and download
- Image and scanned-PDF OCR using Tesseract.js
- Responsive interface styled similarly to TalentLens

## Requirements

- Node.js 18+
- LibreOffice or Apache OpenOffice installed and available as `soffice`/`soffice.exe`

Install LibreOffice:

- Ubuntu/Debian: `sudo apt-get update && sudo apt-get install -y libreoffice tesseract-ocr`
- macOS: `brew install --cask libreoffice`
- Windows: install LibreOffice and add it to `PATH`

## Run locally

```bash
npm install
npm start
```

Open `http://localhost:3000`.

## Verify

```bash
npm test
curl http://localhost:3000/api/health
```

## Notes

- Legacy `.doc` support depends on the LibreOffice import filters available on the server.
- For the best layout fidelity, embed fonts and verify the PDF in LibreOffice or an installed desktop PDF reader.
- OCR accuracy varies by scan quality, language, font, and image resolution.
