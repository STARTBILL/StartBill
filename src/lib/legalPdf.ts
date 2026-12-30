import { jsPDF } from 'jspdf';
import {
  LEGAL_COMPANY_INFO,
  LEGAL_DOCUMENTS,
  LegalDocument,
} from '../data/legalDocuments';

const PAGE_W = 210;
const PAGE_H = 297;
const MARGIN_X = 16;
const CONTENT_W = PAGE_W - MARGIN_X * 2;
const BOTTOM_LIMIT = PAGE_H - 22;

const COLORS = {
  brandBlue: [29, 78, 216] as [number, number, number],
  darkSlate: [15, 23, 42] as [number, number, number],
  bodyText: [51, 65, 85] as [number, number, number],
  muted: [100, 116, 139] as [number, number, number],
  softBlueBg: [239, 246, 255] as [number, number, number],
  softBlueBorder: [191, 219, 254] as [number, number, number],
  cardBg: [248, 250, 252] as [number, number, number],
  border: [226, 232, 240] as [number, number, number],
  emeraldText: [4, 120, 87] as [number, number, number],
  white: [255, 255, 255] as [number, number, number],
};

/**
 * Normalizes typographic Unicode glyphs unsupported by jsPDF's standard WinAnsi Helvetica font
 * while preserving French accented characters (é, è, ê, ë, à, â, ù, û, ô, î, ï, ç, œ->oe).
 */
export function sanitizePdfText(input: string): string {
  return (input || '')
    .replace(/\u1D49/g, 'e') // ᵉ (e.g., 15ᵉ -> 15e)
    .replace(/\u02B3/g, 'r') // ʳ
    .replace(/\u00AA/g, 'a')
    .replace(/[\u2018\u2019\u201A\u201B\u2032]/g, "'")
    .replace(/[\u201C\u201D\u201E\u00AB\u00BB]/g, '"')
    .replace(/[\u2013\u2014]/g, '-')
    .replace(/\u2026/g, '...')
    .replace(/\u2022/g, '-')
    .replace(/\u20AC/g, 'EUR')
    .replace(/\u0153/g, 'oe')
    .replace(/\u0152/g, 'OE')
    .replace(/[\u00A0\u202F\u2009]/g, ' ');
}

function addFooterAllPages(pdf: jsPDF, label: string): void {
  const totalPages = pdf.getNumberOfPages();
  for (let i = 1; i <= totalPages; i++) {
    pdf.setPage(i);
    pdf.setDrawColor(...COLORS.border);
    pdf.setLineWidth(0.3);
    pdf.line(MARGIN_X, PAGE_H - 15, PAGE_W - MARGIN_X, PAGE_H - 15);

    pdf.setFont('helvetica', 'normal');
    pdf.setFontSize(8);
    pdf.setTextColor(...COLORS.muted);
    pdf.text(sanitizePdfText(label), MARGIN_X, PAGE_H - 10);
    pdf.text(
      `Page ${i} / ${totalPages}`,
      PAGE_W - MARGIN_X,
      PAGE_H - 10,
      { align: 'right' }
    );
  }
}

function renderDocumentIntoPdf(
  pdf: jsPDF,
  doc: LegalDocument,
  isFirstPageOfDoc: boolean
): void {
  if (!isFirstPageOfDoc) {
    pdf.addPage();
  }

  let y = 18;

  // Top accent bar
  pdf.setFillColor(...COLORS.brandBlue);
  pdf.rect(0, 0, PAGE_W, 8, 'F');

  // Company & Doc number header row
  pdf.setFont('helvetica', 'bold');
  pdf.setFontSize(9);
  pdf.setTextColor(...COLORS.brandBlue);
  pdf.text(
    sanitizePdfText(`${LEGAL_COMPANY_INFO.name}  |  ${doc.docNumber}`),
    MARGIN_X,
    y
  );
  pdf.setFont('helvetica', 'normal');
  pdf.setFontSize(8.5);
  pdf.setTextColor(...COLORS.muted);
  pdf.text(
    sanitizePdfText(`Revision : ${doc.versionDate}`),
    PAGE_W - MARGIN_X,
    y,
    { align: 'right' }
  );
  y += 6;

  // Category & compliance line
  pdf.setFont('helvetica', 'normal');
  pdf.setFontSize(8);
  pdf.setTextColor(...COLORS.emeraldText);
  pdf.text(
    sanitizePdfText(`${doc.categoryLabel}  -  Conforme RGPD, Loi 25 & LPRPDE`),
    MARGIN_X,
    y
  );
  y += 8;

  // Title
  pdf.setFont('helvetica', 'bold');
  pdf.setFontSize(17);
  pdf.setTextColor(...COLORS.darkSlate);
  const titleLines = pdf.splitTextToSize(sanitizePdfText(doc.title), CONTENT_W);
  pdf.text(titleLines, MARGIN_X, y);
  y += titleLines.length * 7 + 2;

  // Summary
  pdf.setFont('helvetica', 'normal');
  pdf.setFontSize(10);
  pdf.setTextColor(...COLORS.muted);
  const summaryLines = pdf.splitTextToSize(sanitizePdfText(doc.summary), CONTENT_W);
  pdf.text(summaryLines, MARGIN_X, y);
  y += summaryLines.length * 4.8 + 4;

  // Divider
  pdf.setDrawColor(...COLORS.border);
  pdf.setLineWidth(0.4);
  pdf.line(MARGIN_X, y, PAGE_W - MARGIN_X, y);
  y += 7;

  // Sections
  for (const section of doc.sections) {
    const cleanTitle = sanitizePdfText(section.title);
    const titleWrapped = pdf.splitTextToSize(cleanTitle, CONTENT_W - 8);

    // Measure first paragraph to avoid orphan section headers
    const firstPara = section.content[0] ? sanitizePdfText(section.content[0]) : '';
    const firstWrapped = firstPara
      ? pdf.splitTextToSize(firstPara, CONTENT_W - 8)
      : [];
    const neededHeaderHeight =
      titleWrapped.length * 5.2 + Math.min(firstWrapped.length, 2) * 4.5 + 10;

    if (y + neededHeaderHeight > BOTTOM_LIMIT) {
      pdf.addPage();
      pdf.setFillColor(...COLORS.brandBlue);
      pdf.rect(0, 0, PAGE_W, 4, 'F');
      y = 18;
    }

    // Section header with accent bar
    const sectionHeaderH = titleWrapped.length * 5.2 + 4;
    pdf.setFillColor(...COLORS.cardBg);
    pdf.rect(MARGIN_X, y - 4, CONTENT_W, sectionHeaderH, 'F');
    pdf.setFillColor(...COLORS.brandBlue);
    pdf.rect(MARGIN_X, y - 4, 2.2, sectionHeaderH, 'F');

    pdf.setFont('helvetica', 'bold');
    pdf.setFontSize(11);
    pdf.setTextColor(...COLORS.darkSlate);
    pdf.text(titleWrapped, MARGIN_X + 5.5, y + 0.5);
    y += sectionHeaderH + 2.5;

    // Paragraphs
    for (const rawPara of section.content) {
      const cleanPara = sanitizePdfText(rawPara);
      const isSubHeading = /^\d+\.\d+\./.test(cleanPara);

      if (isSubHeading) {
        pdf.setFont('helvetica', 'bold');
        pdf.setFontSize(10);
        pdf.setTextColor(...COLORS.brandBlue);
      } else {
        pdf.setFont('helvetica', 'normal');
        pdf.setFontSize(9.5);
        pdf.setTextColor(...COLORS.bodyText);
      }

      const wrapped = pdf.splitTextToSize(cleanPara, CONTENT_W - 6);
      const lineH = isSubHeading ? 4.8 : 4.6;
      const topGap = isSubHeading ? 2 : 0;

      if (y + topGap + wrapped.length * lineH > BOTTOM_LIMIT) {
        pdf.addPage();
        pdf.setFillColor(...COLORS.brandBlue);
        pdf.rect(0, 0, PAGE_W, 4, 'F');
        y = 18;
        // Re-apply font after page break
        if (isSubHeading) {
          pdf.setFont('helvetica', 'bold');
          pdf.setFontSize(10);
          pdf.setTextColor(...COLORS.brandBlue);
        } else {
          pdf.setFont('helvetica', 'normal');
          pdf.setFontSize(9.5);
          pdf.setTextColor(...COLORS.bodyText);
        }
      }

      y += topGap;
      pdf.text(wrapped, MARGIN_X + 4, y);
      y += wrapped.length * lineH + (isSubHeading ? 1.5 : 2.6);
    }

    y += 4;
  }

  // DPO Box
  const dpoBody = pdf.splitTextToSize(
    sanitizePdfText(
      `Conformément au RGPD et à la Loi 25 québécoise, vous disposez d’un droit permanent d’accès, de rectification, de suppression et de portabilité de vos données.`
    ),
    CONTENT_W - 10
  );
  const dpoMeta1 = pdf.splitTextToSize(
    sanitizePdfText(
      `Responsable (DPO) : ${LEGAL_COMPANY_INFO.dpoName}  |  Courriel : ${LEGAL_COMPANY_INFO.email}`
    ),
    CONTENT_W - 10
  );
  const dpoMeta2 = pdf.splitTextToSize(
    sanitizePdfText(
      `Siège social : ${LEGAL_COMPANY_INFO.headquarters}  |  Société fédérale n° ${LEGAL_COMPANY_INFO.federalNumber}`
    ),
    CONTENT_W - 10
  );

  const boxH = 12 + (dpoBody.length + dpoMeta1.length + dpoMeta2.length) * 4.2 + 4;
  if (y + boxH > BOTTOM_LIMIT) {
    pdf.addPage();
    pdf.setFillColor(...COLORS.brandBlue);
    pdf.rect(0, 0, PAGE_W, 4, 'F');
    y = 18;
  }

  pdf.setFillColor(...COLORS.softBlueBg);
  pdf.setDrawColor(...COLORS.softBlueBorder);
  pdf.setLineWidth(0.4);
  pdf.roundedRect(MARGIN_X, y, CONTENT_W, boxH, 2.5, 2.5, 'FD');

  pdf.setFont('helvetica', 'bold');
  pdf.setFontSize(9.5);
  pdf.setTextColor(...COLORS.brandBlue);
  pdf.text(
    sanitizePdfText('Délégué à la Protection des Données (DPO) & Droits des personnes'),
    MARGIN_X + 5,
    y + 6.5
  );

  let boxY = y + 12;
  pdf.setFont('helvetica', 'normal');
  pdf.setFontSize(8.5);
  pdf.setTextColor(...COLORS.bodyText);
  pdf.text(dpoBody, MARGIN_X + 5, boxY);
  boxY += dpoBody.length * 4.2 + 1.5;

  pdf.setFont('helvetica', 'bold');
  pdf.setTextColor(...COLORS.darkSlate);
  pdf.text(dpoMeta1, MARGIN_X + 5, boxY);
  boxY += dpoMeta1.length * 4.2 + 1;

  pdf.setFont('helvetica', 'normal');
  pdf.setTextColor(...COLORS.muted);
  pdf.text(dpoMeta2, MARGIN_X + 5, boxY);
}

export function buildLegalDocumentPdf(doc: LegalDocument): jsPDF {
  const pdf = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  renderDocumentIntoPdf(pdf, doc, true);
  addFooterAllPages(
    pdf,
    `${LEGAL_COMPANY_INFO.name} - ${doc.docNumber} - ${LEGAL_COMPANY_INFO.website}`
  );
  return pdf;
}

export function buildFullLegalDossierPdf(
  docs: LegalDocument[] = LEGAL_DOCUMENTS
): jsPDF {
  const pdf = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });

  // Cover page
  pdf.setFillColor(...COLORS.darkSlate);
  pdf.rect(0, 0, PAGE_W, 118, 'F');
  pdf.setFillColor(...COLORS.brandBlue);
  pdf.rect(0, 118, PAGE_W, 5, 'F');

  pdf.setFont('helvetica', 'bold');
  pdf.setFontSize(11);
  pdf.setTextColor(147, 197, 253);
  pdf.text(sanitizePdfText(LEGAL_COMPANY_INFO.name), MARGIN_X, 38);

  pdf.setFont('helvetica', 'bold');
  pdf.setFontSize(26);
  pdf.setTextColor(...COLORS.white);
  const coverTitle = pdf.splitTextToSize(
    sanitizePdfText(`Dossier Juridique & Conformité Réglementaire`),
    CONTENT_W
  );
  pdf.text(coverTitle, MARGIN_X, 56);

  pdf.setFont('helvetica', 'normal');
  pdf.setFontSize(12);
  pdf.setTextColor(203, 213, 225);
  pdf.text(
    sanitizePdfText(
      `Recueil officiel de ${docs.length} documents - RGPD, Loi 25 (Québec) & LPRPDE`
    ),
    MARGIN_X,
    80
  );

  pdf.setFontSize(9.5);
  pdf.setTextColor(148, 163, 184);
  pdf.text(
    sanitizePdfText(
      `Édition mise à jour le 29 décembre 2026  |  ${LEGAL_COMPANY_INFO.website}`
    ),
    MARGIN_X,
    102
  );

  // Company metadata card
  let y = 140;
  pdf.setFillColor(...COLORS.cardBg);
  pdf.setDrawColor(...COLORS.border);
  pdf.setLineWidth(0.4);
  pdf.roundedRect(MARGIN_X, y, CONTENT_W, 52, 3, 3, 'FD');

  pdf.setFont('helvetica', 'bold');
  pdf.setFontSize(10.5);
  pdf.setTextColor(...COLORS.darkSlate);
  pdf.text(sanitizePdfText('Identification de la société éditrice'), MARGIN_X + 6, y + 9);

  pdf.setFont('helvetica', 'normal');
  pdf.setFontSize(9.5);
  pdf.setTextColor(...COLORS.bodyText);
  const infoLines = [
    `Dénomination : ${LEGAL_COMPANY_INFO.name} (${LEGAL_COMPANY_INFO.legalForm})`,
    `Numéro de société fédérale : ${LEGAL_COMPANY_INFO.federalNumber}`,
    `Siège social : ${LEGAL_COMPANY_INFO.headquarters}`,
    `Responsable de la protection des renseignements personnels (DPO) : ${LEGAL_COMPANY_INFO.dpoName}`,
    `Courriel officiel : ${LEGAL_COMPANY_INFO.email}  |  Site Web : ${LEGAL_COMPANY_INFO.website}`,
  ];
  let infoY = y + 17;
  for (const line of infoLines) {
    pdf.text(sanitizePdfText(line), MARGIN_X + 6, infoY);
    infoY += 6.5;
  }

  // Table of Contents on cover / next page if needed
  y = 206;
  pdf.setFont('helvetica', 'bold');
  pdf.setFontSize(12);
  pdf.setTextColor(...COLORS.darkSlate);
  pdf.text(sanitizePdfText('Sommaire du dossier'), MARGIN_X, y);
  y += 4;
  pdf.setDrawColor(...COLORS.brandBlue);
  pdf.setLineWidth(0.6);
  pdf.line(MARGIN_X, y, MARGIN_X + 42, y);
  y += 7;

  pdf.setFontSize(8.8);
  for (const item of docs) {
    if (y > PAGE_H - 22) {
      pdf.addPage();
      pdf.setFillColor(...COLORS.brandBlue);
      pdf.rect(0, 0, PAGE_W, 4, 'F');
      y = 20;
    }
    pdf.setFont('helvetica', 'bold');
    pdf.setTextColor(...COLORS.brandBlue);
    pdf.text(sanitizePdfText(item.docNumber), MARGIN_X, y);

    pdf.setFont('helvetica', 'normal');
    pdf.setTextColor(...COLORS.darkSlate);
    const shortLine = pdf.splitTextToSize(sanitizePdfText(item.title), CONTENT_W - 58);
    pdf.text(shortLine[0], MARGIN_X + 22, y);

    pdf.setTextColor(...COLORS.muted);
    pdf.text(sanitizePdfText(item.versionDate), PAGE_W - MARGIN_X, y, {
      align: 'right',
    });
    y += 5.4;
  }

  // Each document on its own page
  for (const doc of docs) {
    renderDocumentIntoPdf(pdf, doc, false);
  }

  addFooterAllPages(
    pdf,
    `${LEGAL_COMPANY_INFO.name} - Dossier juridique (${docs.length} documents) - ${LEGAL_COMPANY_INFO.website}`
  );
  return pdf;
}

export function downloadLegalDocumentPdf(doc: LegalDocument): void {
  const pdf = buildLegalDocumentPdf(doc);
  const safeId = doc.id.replace(/[^a-z0-9_-]/gi, '_');
  pdf.save(`STARTBILL_${doc.docNumber.replace(/\s+/g, '_')}_${safeId}.pdf`);
}

export function downloadFullLegalDossierPdf(
  docs: LegalDocument[] = LEGAL_DOCUMENTS
): void {
  const pdf = buildFullLegalDossierPdf(docs);
  pdf.save('STARTBILL_Dossier_juridique_14_documents.pdf');
}
