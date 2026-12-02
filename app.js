const $ = id => document.getElementById(id);
const $all = selector => [...document.querySelectorAll(selector)];

pdfjsLib.GlobalWorkerOptions.workerSrc = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js';

const state = { convertFile:null, pdfBytes:null, pdfDoc:null, pdfLibDoc:null, page:1, tool:'text', annotations:[], ocrFile:null, ocrText:'' };

function setStatus(id, message, kind='') { const el=$(id); el.textContent=message; el.className='status'+(kind?' '+kind:''); }
function esc(value) { return String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c])); }

function route() {
  const name=['convert','pdf-editor','ocr'].includes(location.hash.slice(1)) ? location.hash.slice(1) : 'convert';
  $all('.page').forEach(page => page.classList.toggle('active', page.id === `page-${name}`));
  $all('[data-page]').forEach(link => link.classList.toggle('active', link.dataset.page === name));
  $('pageTitle').textContent = {convert:'Convert documents','pdf-editor':'PDF editor',ocr:'OCR scanner'}[name];
}
window.addEventListener('hashchange', route); route();

// Conversion
const convertDrop=$('convertDropzone');
convertDrop.onclick=()=>$('convertFile').click();
convertDrop.onkeydown=e=>{if(e.key==='Enter'||e.key===' '){$('convertFile').click();e.preventDefault();}};
for(const eventName of ['dragenter','dragover']) convertDrop.addEventListener(eventName, e=>{e.preventDefault();convertDrop.classList.add('dragover')});
convertDrop.addEventListener('dragleave',()=>convertDrop.classList.remove('dragover'));
convertDrop.addEventListener('drop',e=>{e.preventDefault();convertDrop.classList.remove('dragover');if(e.dataTransfer.files[0])selectConvertFile(e.dataTransfer.files[0])});
$('convertFile').onchange=e=>selectConvertFile(e.target.files[0]);
function selectConvertFile(file){
  const ext=file.name.toLowerCase().split('.').pop();
  if(!['doc','docx','txt'].includes(ext)){setStatus('convertStatus','Unsupported file format.','error');return}
  if(file.size>100*1024*1024){setStatus('convertStatus','File exceeds 100 MB.','error');return}
  state.convertFile=file;$('convertSelection').classList.remove('hidden');$('convertSelection').innerHTML=`<strong>${esc(file.name)}</strong><div class="status">${(file.size/1024/1024).toFixed(2)} MB</div>`;$('convertButton').disabled=false;setStatus('convertStatus','Ready to convert.')
}
$('convertButton').onclick=async()=>{
  if(!state.convertFile)return;
  const button=$('convertButton');button.disabled=true;setStatus('convertStatus','Converting document. This can take a moment…');
  const form=new FormData();form.append('file',state.convertFile);
  try{
    const response=await fetch('./api/convert',{method:'POST',body:form});
    if(!response.ok){const data=await response.json().catch(()=>({error:'Conversion failed.'}));throw Error(data.error)}
    const blob=await response.blob();const suggested=state.convertFile.name.replace(/\.[^.]+$/,'')+'.pdf';const url=URL.createObjectURL(blob);const link=document.createElement('a');link.href=url;link.download=suggested;document.body.append(link);link.click();link.remove();setTimeout(()=>URL.revokeObjectURL(url),1000);setStatus('convertStatus','PDF downloaded.','success')
  }catch(error){setStatus('convertStatus',error.message,'error')}
  finally{button.disabled=false}
};

// PDF editor
$('pdfFile').onchange=e=>loadPdf(e.target.files[0]);
for(const eventName of ['dragenter','dragover']) $('canvasWrap').addEventListener(eventName,e=>e.preventDefault());
$('canvasWrap').addEventListener('drop',e=>{e.preventDefault();const file=e.dataTransfer.files[0];if(file&&(file.type==='application/pdf'||/\.pdf$/i.test(file.name)))loadPdf(file)});

async function loadPdf(file){
  if(!file)return;
  try{
    state.annotations=[];state.page=1;state.pdfBytes=await file.arrayBuffer();state.pdfLibDoc=await PDFLib.PDFDocument.load(state.pdfBytes,{ignoreEncryption:false});state.pdfDoc=await pdfjsLib.getDocument({data:state.pdfBytes.slice(0)}).promise;
    $('canvasWrap').querySelector('.empty-editor')?.remove();$('pdfCanvas').classList.remove('hidden');$('annotationLayer').classList.remove('hidden');$('downloadPdf').disabled=false;await renderPdfPage();setStatus('pdfStatus',esc(file.name),'success')
  }catch(error){setStatus('pdfStatus',`Could not open PDF: ${error.message}`,'error')}
}
async function renderPdfPage(){
  const page=await state.pdfDoc.getPage(state.page);const viewport=page.getViewport({scale:1.25});const canvas=$('pdfCanvas'),context=canvas.getContext('2d');canvas.width=viewport.width;canvas.height=viewport.height;await page.render({canvasContext:context,viewport}).promise;
  const layer=$('annotationLayer');layer.style.left=`${canvas.offsetLeft}px`;layer.style.top=`${canvas.offsetTop}px`;layer.style.width=`${canvas.width}px`;layer.style.height=`${canvas.height}px`;layer.querySelectorAll('.annotation-item').forEach(el=>el.remove());
  state.annotations.filter(a=>a.page===state.page).forEach(a=>createAnnotationElement(a));$('pageCount').textContent=`${state.page} / ${state.pdfDoc.numPages}`
}
function getCanvasPoint(event){const canvas=$('pdfCanvas'),rect=canvas.getBoundingClientRect();return{x:(event.clientX-rect.left)*(canvas.width/rect.width),y:(event.clientY-rect.top)*(canvas.height/rect.height)}}
$('annotationLayer').addEventListener('mousedown',e=>{if(!state.pdfDoc||e.target!==e.currentTarget)return;const point=getCanvasPoint(e);if(state.tool==='erase')return;const item={id:crypto.randomUUID?crypto.randomUUID():String(Date.now()),page:state.page,type:state.tool,x:point.x,y:point.y,width:state.tool==='highlight'?180:0,height:state.tool==='highlight'?22:0,text:''};if(state.tool==='text'){const text=prompt('Enter text');if(!text)return;item.text=text}state.annotations.push(item);createAnnotationElement(item)});
function createAnnotationElement(item){const el=document.createElement('div');el.className=`annotation-item ${item.type==='highlight'?'highlight':''} ${item.type==='marker'?'marker':''}`;el.dataset.id=item.id;if(item.type==='highlight'){el.style.left=`${item.x}px`;el.style.top=`${item.y}px`;el.style.width=`${item.width}px`;el.style.height=`${item.height}px`}else if(item.type==='marker'){el.style.left=`${item.x}px`;el.style.top=`${item.y}px`;el.style.width='14px';el.style.height='14px';el.style.background='#087e78'}else{el.style.left=`${item.x}px`;el.style.top=`${item.y}px`;el.style.padding='2px 4px';el.style.font='12px sans-serif';el.style.whiteSpace='nowrap';el.textContent=item.text}$('annotationLayer').append(el)}
$all('.tool').forEach(button=>button.onclick=()=>{$all('.tool').forEach(b=>b.classList.remove('active'));button.classList.add('active');state.tool=button.dataset.tool});
$('prevPage').onclick=async()=>{if(state.pdfDoc&&state.page>1){state.page--;await renderPdfPage()}};
$('nextPage').onclick=async()=>{if(state.pdfDoc&&state.page<state.pdfDoc.numPages){state.page++;await renderPdfPage()}};

$('downloadPdf').onclick=async()=>{
  if(!state.pdfLibDoc)return;
  try{const pdf=await PDFLib.PDFDocument.load(await state.pdfLibDoc.save());const helvetica=await pdf.embedFont(PDFLib.StandardFonts.Helvetica);const pages=pdf.getPages();const canvas=$('pdfCanvas');
    for(const item of state.annotations){const page=pages[item.page-1];if(!page)continue;const {width,height}=page.getSize();const canvasScaleX=width/canvas.width,canvasScaleY=height/canvas.height;
      if(item.type==='highlight')page.drawRectangle({x:item.x*canvasScaleX,y:height-(item.y*canvasScaleY)-item.height*canvasScaleY,width:item.width*canvasScaleX,height:item.height*canvasScaleY,color:PDFLib.rgb(1,.95,.38),opacity:.55});
      else if(item.type==='marker')page.drawCircle({x:(item.x+7)*canvasScaleX,y:height-(item.y+7)*canvasScaleY,size:7*canvasScaleX,color:PDFLib.rgb(.03,.49,.47),opacity:.9});
      else page.drawText(item.text||'',{x:item.x*canvasScaleX,y:height-(item.y*canvasScaleY)-14*canvasScaleY,size:12,font:helvetica,color:PDFLib.rgb(.05,.1,.12)});
    }
    const bytes=await pdf.save();const blob=new Blob([bytes],{type:'application/pdf'});const url=URL.createObjectURL(blob);const link=document.createElement('a');link.href=url;link.download='edited-document.pdf';document.body.append(link);link.click();link.remove();setTimeout(()=>URL.revokeObjectURL(url),1000);setStatus('pdfStatus','PDF downloaded.','success')
  }catch(error){setStatus('pdfStatus',`Could not save PDF: ${error.message}`,'error')}
};

// OCR
const ocrDrop=$('ocrDropzone');ocrDrop.onclick=()=>$('ocrFile').click();
ocrDrop.onkeydown=e=>{if(e.key==='Enter'||e.key===' '){$('ocrFile').click();e.preventDefault();}};
$('ocrFile').onchange=e=>selectOcrFile(e.target.files[0]);
for(const eventName of ['dragenter','dragover'])ocrDrop.addEventListener(eventName,e=>{e.preventDefault();ocrDrop.classList.add('dragover')});ocrDrop.addEventListener('dragleave',()=>ocrDrop.classList.remove('dragover'));ocrDrop.addEventListener('drop',e=>{e.preventDefault();ocrDrop.classList.remove('dragover');if(e.dataTransfer.files[0])selectOcrFile(e.dataTransfer.files[0])});
function selectOcrFile(file){const ok=file&&(file.type.startsWith('image/')||file.type==='application/pdf'||/\.pdf$/i.test(file.name));if(!ok){setStatus('ocrStatus','Choose an image or PDF.','error');return}state.ocrFile=file;$('ocrSelection').classList.remove('hidden');$('ocrSelection').innerHTML=`<strong>${esc(file.name)}</strong><div class="status">${(file.size/1024/1024).toFixed(2)} MB</div>`;$('runOcr').disabled=false;setStatus('ocrStatus','Ready for OCR.')}
async function ocrImage(source,language,onProgress){const result=await Tesseract.recognize(source,language,{logger:onProgress});return result.data.text||''}
$('runOcr').onclick=async()=>{
 if(!state.ocrFile)return;$('runOcr').disabled=true;setStatus('ocrStatus','Preparing OCR…');state.ocrText='';
 try{
   const language=$('ocrLanguage').value;if(state.ocrFile.type==='application/pdf'||/\.pdf$/i.test(state.ocrFile.name)){const bytes=await state.ocrFile.arrayBuffer();const pdf=await pdfjsLib.getDocument({data:bytes}).promise;for(let i=1;i<=pdf.numPages;i++){setStatus('ocrStatus',`Recognizing page ${i} of ${pdf.numPages}…`);const page=await pdf.getPage(i);const viewport=page.getViewport({scale:1.8});const canvas=document.createElement('canvas');canvas.width=viewport.width;canvas.height=viewport.height;await page.render({canvasContext:canvas.getContext('2d'),viewport}).promise;const text=await ocrImage(canvas,language,m=>{if(m.status)setStatus('ocrStatus',`Page ${i} · ${m.status}${m.progress?` · ${Math.round(m.progress*100)}%`:''}`)});state.ocrText+=text.trim()+('\n\n')}$('ocrText').value=state.ocrText}
   else{const text=await ocrImage(state.ocrFile,language,m=>{if(m.status)setStatus('ocrStatus',`${m.status}${m.progress?` · ${Math.round(m.progress*100)}%`:''}`)});state.ocrText=text;$('ocrText').value=text}
   $('copyOcr').disabled=false;$('downloadOcr').disabled=false;setStatus('ocrStatus',`OCR complete · ${state.ocrText.length.toLocaleString()} characters`,'success');
 }catch(error){setStatus('ocrStatus',`OCR failed: ${error.message}`,'error')}
 finally{$('runOcr').disabled=false}
};
$('ocrText').oninput=e=>{state.ocrText=e.target.value;$('copyOcr').disabled=!state.ocrText;$('downloadOcr').disabled=!state.ocrText};
$('copyOcr').onclick=async()=>{try{await navigator.clipboard.writeText(state.ocrText);setStatus('ocrStatus','Text copied to clipboard.','success')}catch(error){setStatus('ocrStatus','Clipboard access was blocked.','error')}};
$('downloadOcr').onclick=()=>{const blob=new Blob([state.ocrText],{type:'text/plain;charset=utf-8'}),url=URL.createObjectURL(blob),link=document.createElement('a');link.href=url;link.download='ocr-result.txt';document.body.append(link);link.click();link.remove();setTimeout(()=>URL.revokeObjectURL(url),1000)};
