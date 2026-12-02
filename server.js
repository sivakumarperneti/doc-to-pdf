const express = require('express');
const multer = require('multer');
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { spawn } = require('child_process');

const app = express();
const port = process.env.PORT || 3000;
const upload = multer({ dest: os.tmpdir(), limits: { fileSize: 100 * 1024 * 1024 } });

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
    child.stderr.on('data', chunk => { stderr += chunk.toString(); });
    child.on('error', error => reject(new Error(`LibreOffice is unavailable: ${error.message}`)));
    child.on('close', code => {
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

  const allowed = ['.doc', '.docx', '.txt'];
  const ext = path.extname(req.file.originalname).toLowerCase();
  if (!allowed.includes(ext)) {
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
    res.status(500).json({ error: error.message });
  }
});

app.post('/api/ocr', upload.single('file'), async (req, res) => {
  if (!req.file) return res.status(400).json({ error: 'An image or PDF page is required.' });

  try {
    const Tesseract = require('tesseract.js');
    const language = (req.body.language || 'eng').replace(/[^a-z0-9_+]/gi, '');
    const result = await Tesseract.recognize(req.file.path, language, {
      logger: () => {}
    });

    await cleanup([req.file.path]);
    res.json({ text: result.data.text || '', confidence: result.data.confidence || 0 });
  } catch (error) {
    await cleanup([req.file.path]);
    res.status(500).json({ error: `OCR failed: ${error.message}` });
  }
});

app.get('/api/health', (_req, res) => res.json({ status: 'ok' }));
app.listen(port, () => console.log(`Doc-to-PDF listening on http://localhost:${port}`));
