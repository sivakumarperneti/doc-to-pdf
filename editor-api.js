// Loaded after app.js by the Express HTML response, so this script can use its editor state.
(() => {
  const fileInput = document.getElementById('pdfFile');
  const canvasWrap = document.getElementById('canvasWrap');
  const downloadButton = document.getElementById('downloadPdf');
  const status = document.getElementById('pdfStatus');
  if (!fileInput || !canvasWrap || !downloadButton) return;

  // Keep the original file for the API request; the rendering library may normalize bytes.
  fileInput.addEventListener('change', event => {
    if (event.target.files?.[0]) state.originalPdfFile = event.target.files[0];
  });
  canvasWrap.addEventListener('drop', event => {
    const file = event.dataTransfer?.files?.[0];
    if (file && (file.type === 'application/pdf' || /\.pdf$/i.test(file.name))) {
      state.originalPdfFile = file;
    }
  });

  downloadButton.onclick = async () => {
    if (!state.pdfDoc || !state.originalPdfFile) {
      status.textContent = 'Open a PDF before saving edits.';
      status.className = 'status error';
      return;
    }

    downloadButton.disabled = true;
    status.textContent = 'Applying annotations to PDF…';
    status.className = 'status';

    try {
      const viewports = [];
      for (let pageNumber = 1; pageNumber <= state.pdfDoc.numPages; pageNumber += 1) {
        const page = await state.pdfDoc.getPage(pageNumber);
        const viewport = page.getViewport({ scale: 1.25 });
        viewports.push({ width: viewport.width, height: viewport.height });
      }

      const form = new FormData();
      form.append('file', state.originalPdfFile, state.originalPdfFile.name);
      form.append('annotations', JSON.stringify(state.annotations));
      form.append('viewports', JSON.stringify(viewports));

      const response = await fetch('./api/pdf/edit', { method: 'POST', body: form });
      if (!response.ok) {
        const result = await response.json().catch(() => ({ error: 'Could not save edited PDF.' }));
        throw new Error(result.error || 'Could not save edited PDF.');
      }

      const blob = await response.blob();
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      const baseName = state.originalPdfFile.name.replace(/\.pdf$/i, '') || 'document';
      link.download = `edited-${baseName}.pdf`;
      document.body.append(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      status.textContent = 'Edited PDF downloaded.';
      status.className = 'status success';
    } catch (error) {
      status.textContent = error.message || 'Could not save edited PDF.';
      status.className = 'status error';
    } finally {
      downloadButton.disabled = false;
    }
  };
})();
