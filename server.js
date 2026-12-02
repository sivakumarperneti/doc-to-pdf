const express = require('express');
const multer = require('multer');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn } = require('child_process');
const { PDFDocument, StandardFonts, rgb } = require('pdf-lib');

const app = express();
const port = process.env.PORT || 3000;
const MAX_FILE_SIZE = 100 * 1024 * 1024;
const upload = multer({
  dest: os.tmpdir(),
  limits: { fileSize: MAX_FILE_SIZE, fields: 4, fieldSize: 5 * 1024 * 1024, files: 1 }
});

app.use(express.json({ limit: '20mb' }));
app.use(express.static(__dirname));

function runLibreOffice(inputPath, outputDir) {
  return new Promise((resolve, reject) => {
    const soffice = process.platform === 'win32' ? 'soffice.exe' : 'soffice';
    const child = spawn(soffice, [
      '--headless', '--nologo', '--nofirststartwizard',
      '--convert-to', 'pdf:writer_pdf_Export', '--outdir', outputDir, inputPath
    ], { windowsHide: true });

    let stderr = '';
    const timeout = setTimeout(() => child.kill('SIGKILL'), 120_000);
    child.stderr.on('data', chunk => { stderr += chunk.toString(); });
    child.on('error', error => {
      clearTimeout(timeout);
      reject(new Error(`LibreOffice is unavailable: ${error.message}`));
    });
    child.on('close', code => {
      clearTimeout(timeout);
      if (code !== 0) return reject(new Error(stderr.trim() || `LibreOffice exited with code ${code}`));
      resolve();
    });
  });
}

async function cleanup(files) {
  await Promise.all(files.filter(Boolean).map(file => fs.promises.rm(file, { recursive: true, force: true }).catch(() => {})));
}

app.post('/api/convert', upload.single('file'), async (req, res) => {
  if (!req.file) return res.status(400).json({ error: 'A DOC, DOCX, or TXT file is required.' });

  const ext = path.extname(req.file.originalname).toLowerCase();
  if (!['.doc', '.docx', '.txt'].includes(ext)) {
    await cleanup([req.file.path]);
    return res.status(400).json({ error: 'Supported formats are DOC, DOCX, and TXT.' });
  }

  const workDir = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'doctopdf-'));
  const safeBase = path.basename(req.file.originalname, ext).replace(/[^a-z0-9._-]/gi, '_') || 'document';
  const inputPath = path.join(workDir, `${safeBase}${ext}`);
  const outputPath = path.join(workDir, `${safeBase}.pdf`);

  try {
    await fs.promises.copyFile(req.file.path, inputPath);
    await runLibreOffice(inputPath, workDir);

    if (!fs.existsSync(outputPath)) {
      throw new Error('LibreOffice did not produce a PDF. Verify the source document is valid.');
    }

    res.download(outputPath, `${safeBase}.pdf`, async error => {
      if (error) console.error(error);
      await cleanup([req.file.path, workDir]);
    });
  } catch (error) {
    await cleanup([req.file.path, workDir]);
    if (!res.headersSent) res.status(500).json({ error: error.message });
  }
});

// Apply browser-created annotations to the uploaded PDF and return the edited document.
app.post('/api/pdf/edit', upload.single('file'), async (req, res) => {
  if (!req.file) return res.status(400).json({ error: 'A PDF file is required.' });
  const tempFile = req.file.path;

  try {
    if (path.extname(req.file.originalname).toLowerCase() !== '.pdf') {
      return res.status(400).json({ error: 'Only PDF files can be edited.' });
    }

    let annotations;
    let viewports;
    try {
      annotations = JSON.parse(req.body.annotations || '[]');
      viewports = JSON.parse(req.body.viewports || '[]');
    } catch {
      return res.status(400).json({ error: 'Annotation data is invalid.' });
    }
    if (!Array.isArray(annotations) || annotations.length > 10000 || !Array.isArray(viewports)) {
      return res.status(400).json({ error: 'The annotation request is invalid or too large.' });
    }

    const pdf = await PDFDocument.load(await fs.promises.readFile(tempFile));
    const pages = pdf.getPages();
    const font = await pdf.embedFont(StandardFonts.Helvetica);

    for (const item of annotations) {
      const pageNumber = Number(item.page);
      if (!Number.isInteger(pageNumber) || pageNumber < 1 || pageNumber > pages.length) continue;
      if (!['text', 'highlight', 'marker'].includes(item.type)) continue;

      const viewport = viewports[pageNumber - 1];
      const viewportWidth = Number(viewport?.width);
      const viewportHeight = Number(viewport?.height);
      if (!(viewportWidth > 0) || !(viewportHeight > 0)) continue;

      const page = pages[pageNumber - 1];
      const { width, height } = page.getSize();
      const scaleX = width / viewportWidth;
      const scaleY = height / viewportHeight;
      const x = Number(item.x);
      const y = Number(item.y);
      if (!Number.isFinite(x) || !Number.isFinite(y)) continue;

      if (item.type === 'highlight') {
        const boxWidth = Number(item.width);
        const boxHeight = Number(item.height);
        if (!(boxWidth > 0) || !(boxHeight > 0)) continue;
        page.drawRectangle({
          x: x * scaleX,
          y: height - (y + boxHeight) * scaleY,
          width: boxWidth * scaleX,
          height: boxHeight * scaleY,
          color: rgb(1, 0.95, 0.38),
          opacity: 0.55
        });
      } else if (item.type === 'marker') {
        page.drawCircle({
          x: (x + 7) * scaleX,
          y: height - (y + 7) * scaleY,
          size: 7 * scaleX,
          color: rgb(0.03, 0.49, 0.47),
          opacity: 0.9
        });
      } else {
        const text = String(item.text || '').slice(0, 10000);
        page.drawText(text, {
          x: x * scaleX,
          y: height - y * scaleY - 14 * scaleY,
          size: 12 * scaleY,
          font,
          color: rgb(0.05, 0.1, 0.12),
          maxWidth: Math.max(1, width - x * scaleX)
        });
      }
    }

    const output = Buffer.from(await pdf.save());
    const baseName = path.basename(req.file.originalname, path.extname(req.file.originalname))
      .replace(/[^a-z0-9._-]/gi, '_') || 'document';
    res.set({ 'Content-Type': 'application/pdf', 'Content-Disposition': `attachment; filename="edited-${baseName}.pdf"` });
    return res.send(output);
  } catch (error) {
    return res.status(400).json({ error: `Could not edit PDF: ${error.message}` });
  } finally {
    await cleanup([tempFile]);
  }
});

app.post('/api/ocr', upload.single('file'), async (req, res) => {
  if (!req.file) return res.status(400).json({ error: 'An image or PDF page is required.' });

  try {
    const Tesseract = require('tesseract.js');
    const language = (req.body.language || 'eng').replace(/[^a-z0-9_+]/gi, '');
    const result = await Tesseract.recognize(req.file.path, language, { logger: () => {} });
    await cleanup([req.file.path]);
    res.json({ text: result.data.text || '', confidence: result.data.confidence || 0 });
  } catch (error) {
    await cleanup([req.file.path]);
    res.status(500).json({ error: `OCR failed: ${error.message}` });
  }
});

app.get('/api/health', (_req, res) => res.json({ status: 'ok' }));
app.listen(port, () => console.log(`Doc-to-PDF listening on http://localhost:${port}`));
