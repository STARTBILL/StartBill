import type { Invoice } from '../types';
import { isSafeImageSrc } from './inputSecurity';
import { sanitizeFilename } from './fileSecurity';

/**
 * Utility for generating clean, professional 1-page A4 invoice PDFs.
 * Uses an isolated off-screen staging clone at exact A4 proportion (794px) and (0,0) coordinates
 * so html2canvas never inherits scroll offsets, sidebar width, or clipping.
 * Sanitizes cloned DOM nodes, image URLs, and filenames before rendering/downloading.
 */

export function stripEmojis(value?: string | null): string {
  if (!value) return '';
  return value
    .replace(/[\u{1F1E6}-\u{1F1FF}]/gu, '')
    .replace(/[\p{Extended_Pictographic}\p{Emoji_Presentation}]/gu, '')
    .replace(/[\u{2600}-\u{27BF}\u{2300}-\u{23FF}\u{2B00}-\u{2BFF}\u{FE00}-\u{FE0F}\u{200D}]/gu, '')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

function stripEmojisPreserveSpacing(value: string): string {
  return value
    .replace(/[\u{1F1E6}-\u{1F1FF}]/gu, '')
    .replace(/[\p{Extended_Pictographic}\p{Emoji_Presentation}]/gu, '')
    .replace(/[\u{2600}-\u{27BF}\u{2300}-\u{23FF}\u{2B00}-\u{2BFF}\u{FE00}-\u{FE0F}\u{200D}]/gu, '');
}

let colorCanvasCtx: CanvasRenderingContext2D | null = null;
function getColorCtx(): CanvasRenderingContext2D | null {
  if (colorCanvasCtx) return colorCanvasCtx;
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.width = 1;
  canvas.height = 1;
  colorCanvasCtx = canvas.getContext('2d', { willReadFrequently: true });
  return colorCanvasCtx;
}

function resolveColorToRgba(color: string): string {
  if (!color || color === 'none' || color === 'transparent' || color === 'inherit' || color === 'initial') {
    return color;
  }
  if (!/(oklch|oklab|color-mix|color\(|lab\(|lch\()/i.test(color)) {
    return color;
  }
  const ctx = getColorCtx();
  if (!ctx) return '#1e293b';
  try {
    ctx.clearRect(0, 0, 1, 1);
    ctx.fillStyle = 'rgba(0,0,0,0)';
    ctx.fillStyle = color;
    ctx.fillRect(0, 0, 1, 1);
    const data = ctx.getImageData(0, 0, 1, 1).data;
    const a = Number((data[3] / 255).toFixed(3));
    return `rgba(${data[0]}, ${data[1]}, ${data[2]}, ${a})`;
  } catch {
    return 'rgba(30, 41, 59, 1)';
  }
}

interface ResolvedNodeColors {
  color: string;
  backgroundColor: string;
  borderTopColor: string;
  borderRightColor: string;
  borderBottomColor: string;
  borderLeftColor: string;
  outlineColor: string;
  fill: string;
  stroke: string;
}

export interface DownloadInvoiceOptions {
  invoiceId: string;
  elementId?: string;
  invoice?: Invoice;
  companyName?: string;
  onStart?: () => void;
  onSuccess?: () => void;
  onError?: (err: unknown) => void;
}

export interface GeneratedInvoicePdf {
  blob: Blob;
  file: File;
  fileName: string;
}

async function buildPdfFromDomElement(element: HTMLElement, invoiceId: string): Promise<GeneratedInvoicePdf> {
  const html2canvasModule = await import('html2canvas');
  const html2canvas = html2canvasModule.default;
  const { jsPDF } = await import('jspdf');

  const STAGE_ID = 'startbill-pdf-render-stage';
  const A4_WIDTH_PX = 794;

  // Snapshot resolved RGB colors from live DOM before cloning
  const liveNodes = [element, ...Array.from(element.querySelectorAll('*'))] as HTMLElement[];
  const resolvedColors: ResolvedNodeColors[] = liveNodes.map((node) => {
    const cs = window.getComputedStyle(node);
    return {
      color: resolveColorToRgba(cs.color),
      backgroundColor: resolveColorToRgba(cs.backgroundColor),
      borderTopColor: resolveColorToRgba(cs.borderTopColor),
      borderRightColor: resolveColorToRgba(cs.borderRightColor),
      borderBottomColor: resolveColorToRgba(cs.borderBottomColor),
      borderLeftColor: resolveColorToRgba(cs.borderLeftColor),
      outlineColor: resolveColorToRgba(cs.outlineColor),
      fill: resolveColorToRgba(cs.fill),
      stroke: resolveColorToRgba(cs.stroke),
    };
  });

  // Create clean off-screen staging wrapper at fixed A4 pixel width
  const existingStage = document.getElementById(STAGE_ID);
  if (existingStage) existingStage.remove();

  const stage = document.createElement('div');
  stage.id = STAGE_ID;
  stage.style.position = 'fixed';
  stage.style.left = '-10000px';
  stage.style.top = '0px';
  stage.style.width = `${A4_WIDTH_PX}px`;
  stage.style.minWidth = `${A4_WIDTH_PX}px`;
  stage.style.maxWidth = `${A4_WIDTH_PX}px`;
  stage.style.margin = '0';
  stage.style.padding = '0';
  stage.style.backgroundColor = '#ffffff';
  stage.style.zIndex = '-9999';
  stage.style.pointerEvents = 'none';

  const clonedEl = element.cloneNode(true) as HTMLElement;
  clonedEl.id = `${element.id || 'printable-invoice-content'}-staged`;
  clonedEl.style.boxShadow = 'none';
  clonedEl.style.border = 'none';
  clonedEl.style.borderRadius = '0';
  clonedEl.style.margin = '0';
  clonedEl.style.width = `${A4_WIDTH_PX}px`;
  clonedEl.style.minWidth = `${A4_WIDTH_PX}px`;
  clonedEl.style.maxWidth = `${A4_WIDTH_PX}px`;
  clonedEl.style.backgroundColor = '#ffffff';
  clonedEl.style.padding = '28px 34px';
  clonedEl.style.boxSizing = 'border-box';
  clonedEl.style.overflow = 'visible';

  const clonedNodes = [clonedEl, ...Array.from(clonedEl.querySelectorAll('*'))] as HTMLElement[];
  const len = Math.min(clonedNodes.length, resolvedColors.length);
  for (let i = 0; i < len; i++) {
    const cNode = clonedNodes[i];
    const rc = resolvedColors[i];
    if (cNode.style && rc) {
      cNode.style.color = rc.color;
      cNode.style.backgroundColor = rc.backgroundColor;
      cNode.style.borderTopColor = rc.borderTopColor;
      cNode.style.borderRightColor = rc.borderRightColor;
      cNode.style.borderBottomColor = rc.borderBottomColor;
      cNode.style.borderLeftColor = rc.borderLeftColor;
      cNode.style.outlineColor = rc.outlineColor;
      if (rc.fill && rc.fill !== 'none') cNode.style.fill = rc.fill;
      if (rc.stroke && rc.stroke !== 'none') cNode.style.stroke = rc.stroke;
      cNode.style.boxShadow = 'none';
    }
    if (cNode.classList?.contains('overflow-x-auto')) {
      cNode.style.overflow = 'visible';
    }
  }

  // Strip dangerous/executable elements & inline event handlers before PDF capture
  const dangerousEls = clonedEl.querySelectorAll('script, iframe, object, embed, link[rel="import"], foreignObject');
  dangerousEls.forEach((el) => el.remove());

  const allClonedNodes = [clonedEl, ...Array.from(clonedEl.querySelectorAll('*'))];
  for (const node of allClonedNodes) {
    for (const attr of Array.from(node.attributes)) {
      if (attr.name.toLowerCase().startsWith('on')) {
        node.removeAttribute(attr.name);
      }
    }
  }

  // Strip any residual emojis from text nodes inside the staged invoice
  const walker = document.createTreeWalker(clonedEl, NodeFilter.SHOW_TEXT);
  let textNode = walker.nextNode();
  while (textNode) {
    if (textNode.nodeValue) {
      textNode.nodeValue = stripEmojisPreserveSpacing(textNode.nodeValue);
    }
    textNode = walker.nextNode();
  }

  const images = clonedEl.getElementsByTagName('img');
  for (let i = 0; i < images.length; i++) {
    const img = images[i];
    const src = img.getAttribute('src') || '';
    const safeSrc = isSafeImageSrc(src);
    if (!safeSrc) {
      img.removeAttribute('src');
      img.style.display = 'none';
      continue;
    }
    img.setAttribute('src', safeSrc);
    if (safeSrc.startsWith('http') && !safeSrc.startsWith(window.location.origin)) {
      img.crossOrigin = 'anonymous';
    }
  }

  stage.appendChild(clonedEl);
  document.body.appendChild(stage);

  try {
    await new Promise<void>((resolve) => requestAnimationFrame(() => setTimeout(resolve, 60)));

    const captureHeight = Math.max(clonedEl.scrollHeight, clonedEl.offsetHeight, 600);

    const canvas = await html2canvas(clonedEl, {
      scale: 2,
      useCORS: true,
      allowTaint: false,
      backgroundColor: '#ffffff',
      width: A4_WIDTH_PX,
      height: captureHeight,
      windowWidth: A4_WIDTH_PX,
      windowHeight: captureHeight,
      scrollX: 0,
      scrollY: 0,
      x: 0,
      y: 0,
      logging: false,
      imageTimeout: 8000,
      onclone: (clonedDoc) => {
        // Neutralize modern CSS color functions in <style> tags so html2canvas parser never throws
        const styleTags = Array.from(clonedDoc.querySelectorAll('style'));
        for (const styleTag of styleTags) {
          if (styleTag.textContent && /(oklch|oklab|color-mix)\(/i.test(styleTag.textContent)) {
            styleTag.textContent = styleTag.textContent
              .replace(/color-mix\([^;{}]+\)/gi, 'rgba(15, 23, 42, 0.1)')
              .replace(/oklch\([^)]+\)/gi, '#334155')
              .replace(/oklab\([^)]+\)/gi, '#334155');
          }
        }

        const rootEl = clonedDoc.getElementById('root');
        if (rootEl) {
          rootEl.style.display = 'none';
        }

        const clonedStage = clonedDoc.getElementById(STAGE_ID);
        if (clonedStage) {
          clonedStage.style.position = 'static';
          clonedStage.style.left = '0px';
          clonedStage.style.top = '0px';
          clonedStage.style.zIndex = '1';
          clonedStage.style.margin = '0';
          clonedStage.style.padding = '0';
          clonedStage.style.width = `${A4_WIDTH_PX}px`;
        }
      },
    });

    const imgData = canvas.toDataURL('image/png');
    const pdf = new jsPDF({
      orientation: 'portrait',
      unit: 'pt',
      format: 'a4',
    });

    const pdfWidth = pdf.internal.pageSize.getWidth();
    const pdfHeight = pdf.internal.pageSize.getHeight();
    const margin = 16;
    const availableWidth = pdfWidth - margin * 2;
    const availableHeight = pdfHeight - margin * 2;

    const ratio = Math.min(availableWidth / canvas.width, availableHeight / canvas.height);
    const printWidth = canvas.width * ratio;
    const printHeight = canvas.height * ratio;
    const xOffset = margin + (availableWidth - printWidth) / 2;
    const yOffset = margin;

    pdf.addImage(imgData, 'PNG', xOffset, yOffset, printWidth, printHeight);

    const safeId = sanitizeFilename(stripEmojis(invoiceId) || invoiceId, 'facture');
    const fileName = `Facture_${safeId}.pdf`;
    const blob = pdf.output('blob');
    const file = new File([blob], fileName, { type: 'application/pdf' });
    return { blob, file, fileName };
  } finally {
    stage.remove();
  }
}

async function buildPdfFromInvoiceData(invoice: Invoice, companyName?: string): Promise<GeneratedInvoicePdf> {
  const { jsPDF } = await import('jspdf');
  const pdf = new jsPDF({ orientation: 'portrait', unit: 'pt', format: 'a4' });
  const safeId = stripEmojis(invoice.id) || invoice.id;
  const sender = stripEmojis(companyName || invoice.companyName || 'StartBill Canada');
  const client = stripEmojis(invoice.clientName);

  pdf.setFont('helvetica', 'bold');
  pdf.setFontSize(18);
  pdf.text('FACTURE', 48, 56);

  pdf.setFontSize(11);
  pdf.text(sender, 48, 80);
  pdf.setFont('helvetica', 'normal');
  pdf.setFontSize(10);
  pdf.text(`Numéro : ${safeId}`, 400, 56);
  pdf.text(`Date : ${stripEmojis(invoice.date)}`, 400, 72);
  pdf.text(`Échéance : ${stripEmojis(invoice.dueDate || invoice.date)}`, 400, 88);
  pdf.text(`Statut : ${stripEmojis(invoice.status)}`, 400, 104);

  pdf.setDrawColor(226, 232, 240);
  pdf.line(48, 122, 547, 122);

  pdf.setFont('helvetica', 'bold');
  pdf.text('FACTURÉ À :', 48, 146);
  pdf.setFont('helvetica', 'normal');
  pdf.text(client, 48, 162);

  let y = 200;
  pdf.setFont('helvetica', 'bold');
  pdf.text('Description', 48, y);
  pdf.text('Qté', 330, y);
  pdf.text('Prix unit.', 390, y);
  pdf.text('Total', 485, y);
  pdf.line(48, y + 6, 547, y + 6);
  y += 24;

  pdf.setFont('helvetica', 'normal');
  const items = (invoice.items && invoice.items.length > 0
    ? invoice.items
    : [{ description: 'Prestation de services', quantity: 1, unitPrice: invoice.subtotal, total: invoice.subtotal }]
  ).slice(0, 100);

  for (const item of items) {
    if (y > 720) {
      pdf.addPage();
      y = 56;
    }
    const safeDesc = (stripEmojis(item.description) || 'Prestation').slice(0, 65);
    const qty = Number.isFinite(Number(item.quantity)) ? Math.max(0, Number(item.quantity)) : 0;
    const unitP = Number.isFinite(Number(item.unitPrice)) ? Math.max(0, Number(item.unitPrice)) : 0;
    const lineTot = Number.isFinite(Number(item.total)) ? Math.max(0, Number(item.total)) : 0;
    pdf.text(safeDesc, 48, y);
    pdf.text(String(qty), 330, y);
    pdf.text(`${unitP.toFixed(2)} $`, 390, y);
    pdf.text(`${lineTot.toFixed(2)} $`, 485, y);
    y += 20;
  }

  if (y > 680) {
    pdf.addPage();
    y = 56;
  }

  y += 16;
  pdf.line(330, y, 547, y);
  y += 20;
  pdf.text('Sous-total HT :', 330, y);
  pdf.text(`${Number(invoice.subtotal || 0).toFixed(2)} $`, 485, y);
  y += 18;
  if (invoice.tps) {
    pdf.text('TPS / Taxe 1 :', 330, y);
    pdf.text(`${Number(invoice.tps).toFixed(2)} $`, 485, y);
    y += 18;
  }
  if (invoice.tvq) {
    pdf.text('TVQ / Taxe 2 :', 330, y);
    pdf.text(`${Number(invoice.tvq).toFixed(2)} $`, 485, y);
    y += 18;
  }
  pdf.setFont('helvetica', 'bold');
  pdf.setFontSize(12);
  pdf.text('TOTAL TTC :', 330, y + 4);
  pdf.text(`${Number(invoice.total || 0).toFixed(2)} $ ${stripEmojis(invoice.currency || 'CAD')}`, 455, y + 4);

  const cleanFileId = sanitizeFilename(safeId, 'facture');
  const fileName = `Facture_${cleanFileId}.pdf`;
  const blob = pdf.output('blob');
  const file = new File([blob], fileName, { type: 'application/pdf' });
  return { blob, file, fileName };
}

export async function generateInvoicePdfFile({
  invoiceId,
  elementId = 'printable-invoice-content',
  invoice,
  companyName,
}: DownloadInvoiceOptions): Promise<GeneratedInvoicePdf> {
  const element = document.getElementById(elementId);
  if (element) {
    return buildPdfFromDomElement(element, invoiceId);
  }
  if (invoice) {
    return buildPdfFromInvoiceData(invoice, companyName);
  }
  throw new Error(`Élément #${elementId} introuvable.`);
}

export function triggerBlobDownload(blob: Blob, fileName: string): void {
  const safeName = sanitizeFilename(fileName, 'document.pdf');
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = safeName;
  link.rel = 'noopener noreferrer';
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}

export async function downloadInvoicePdf({
  invoiceId,
  elementId = 'printable-invoice-content',
  invoice,
  companyName,
  onStart,
  onSuccess,
  onError,
}: DownloadInvoiceOptions): Promise<void> {
  if (onStart) onStart();

  try {
    const generated = await generateInvoicePdfFile({
      invoiceId,
      elementId,
      invoice,
      companyName,
    });
    triggerBlobDownload(generated.blob, generated.fileName);
    if (onSuccess) onSuccess();
  } catch (err) {
    console.error('Direct PDF export error, triggering clean single-page print fallback:', err);

    const prevTitle = document.title;
    document.title = `Facture_${stripEmojis(invoiceId) || invoiceId}`;
    window.print();
    document.title = prevTitle;

    if (onError) onError(err);
  }
}
