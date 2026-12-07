import { qrRuns, qrModules } from './voucherQr';
import {
  VOUCHER_RGB,
  VOUCHER_HEX,
  VOUCHER_FONT,
  VOUCHER_LINE,
  VOUCHER_COPY_TITLES,
  VOUCHER_STUDENT_ROWS,
  formatLineItemAmount,
} from './voucherTheme';
import jsPDF from 'jspdf';
import { paymentModeText, isBankedMode } from './paymentMode';
import JSZip from 'jszip';
import {
  FeeVoucher,
  InstituteProfile,
  BankAccount,
  Student,
  SchoolClass,
  FeeTemplate,
  ParticularKind,
  VoucherItem,
  PaymentTransaction,
  PaymentReceiptData,
  VoucherCopyType,
} from '../types';
import { formatCurrency, formatMonthName, getAppliedFineAmount, numberToWords, getCurrencyCode, type StudentLedgerSummary } from './feeMath';

export interface PdfExportContext {
  institute: InstituteProfile;
  bankAccounts: BankAccount[];
  students: Student[];
  classes: SchoolClass[];
  templates?: FeeTemplate[];
  /** Required wherever vouchers are rendered (reports do not use it). */
  roundingMultiple?: number;
  themeColor?: string;
  copyOrder?: VoucherCopyType[];
  copiesToInclude?: VoucherCopyType[];
}

export interface PdfExportOptions {
  mode: 'single_pdf' | 'zip_pdfs';
}

const imageCache = new Map<string, string>();

/**
 * Convert hex color string to RGB tuple
 */
function hexToRgb(hex?: string): [number, number, number] {
  if (!hex) return [15, 118, 110]; // default teal-700
  const clean = hex.replace('#', '').trim();
  if (clean.length === 3) {
    const r = parseInt(clean[0] + clean[0], 16);
    const g = parseInt(clean[1] + clean[1], 16);
    const b = parseInt(clean[2] + clean[2], 16);
    return [isNaN(r) ? 15 : r, isNaN(g) ? 118 : g, isNaN(b) ? 110 : b];
  }
  if (clean.length === 6) {
    const r = parseInt(clean.slice(0, 2), 16);
    const g = parseInt(clean.slice(2, 4), 16);
    const b = parseInt(clean.slice(4, 6), 16);
    return [isNaN(r) ? 15 : r, isNaN(g) ? 118 : g, isNaN(b) ? 110 : b];
  }
  return [15, 118, 110];
}

/**
 * Truncate text with ellipsis if it exceeds the maxWidth in millimeters
 */
function truncatePdfText(doc: jsPDF, text: string, maxWidthMm: number): string {
  if (!text) return '';
  if (doc.getTextWidth(text) <= maxWidthMm) return text;
  let candidate = text;
  while (candidate.length > 0 && doc.getTextWidth(candidate + '…') > maxWidthMm) {
    candidate = candidate.slice(0, -1);
  }
  return candidate ? candidate + '…' : text;
}

/**
 * Preload and convert an image URL to a high-quality PNG data URL for jsPDF embedding
 */
export async function preloadImageForPdf(url?: string): Promise<string | null> {
  if (!url || typeof window === 'undefined') return null;
  const trimmed = url.trim();
  if (!trimmed) return null;
  if (trimmed.startsWith('data:image/')) return trimmed;
  if (imageCache.has(trimmed)) return imageCache.get(trimmed)!;

  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'Anonymous';
    img.onload = () => {
      try {
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(img.naturalWidth || img.width || 128, 64);
        canvas.height = Math.max(img.naturalHeight || img.height || 128, 64);
        const ctx = canvas.getContext('2d');
        if (ctx) {
          ctx.drawImage(img, 0, 0);
          const dataUrl = canvas.toDataURL('image/png');
          imageCache.set(trimmed, dataUrl);
          resolve(dataUrl);
          return;
        }
      } catch (err) {
        console.warn('Canvas conversion failed for PDF logo:', err);
      }
      resolve(trimmed);
    };
    img.onerror = () => {
      console.warn('Image preloading failed for PDF logo:', trimmed);
      resolve(null);
    };
    img.src = trimmed;
  });
}

/**
 * Render RTL text (such as Arabic, Persian or Hebrew) to a high-DPI PNG data URL using native browser canvas text shaping.
 * This guarantees proper cursive-script ligature connections, right-to-left orientation, and zero glyph corruption in jsPDF.
 */
function renderRtlTextToImage(
  text: string,
  widthMm: number,
  options?: {
    fontSizePt?: number;
    textColor?: string;
  }
): { dataUrl: string; widthMm: number; heightMm: number } | null {
  if (!text || typeof document === 'undefined') return null;

  const dpr = 4; // 4x supersampling for crisp vector-like print quality
  const pxPerMm = 3.7795275591; // Standard 96 DPI to mm
  const canvasWidthPx = Math.max(10, Math.round(widthMm * pxPerMm * dpr));

  const tempCanvas = document.createElement('canvas');
  const tempCtx = tempCanvas.getContext('2d');
  if (!tempCtx) return null;

  const fontSizePx = (options?.fontSizePt || 6.8) * 1.333 * dpr;
  const fontFamily =
    "'Noto Sans Arabic', 'Noto Sans Hebrew', 'Segoe UI', Tahoma, sans-serif";
  const fontStyle = `600 ${fontSizePx}px ${fontFamily}`;
  tempCtx.font = fontStyle;
  tempCtx.direction = 'rtl';

  // Measure and wrap words to avoid any clipping
  const maxLineAvailablePx = (widthMm * pxPerMm - 2) * dpr;
  const words = text.trim().split(/\s+/);
  const lines: string[] = [];
  let currentLine = '';

  for (const word of words) {
    const candidate = currentLine ? `${currentLine} ${word}` : word;
    const metrics = tempCtx.measureText(candidate);
    if (metrics.width > maxLineAvailablePx && currentLine) {
      lines.push(currentLine);
      currentLine = word;
    } else {
      currentLine = candidate;
    }
  }
  if (currentLine) {
    lines.push(currentLine);
  }

  const lineHeightPx = fontSizePx * 1.65;
  const verticalPaddingPx = 1.5 * dpr;
  const totalCanvasHeightPx = Math.max(10, Math.round(lines.length * lineHeightPx + verticalPaddingPx * 2));
  const heightMm = totalCanvasHeightPx / (pxPerMm * dpr);

  // Main drawing canvas
  const canvas = document.createElement('canvas');
  canvas.width = canvasWidthPx;
  canvas.height = totalCanvasHeightPx;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  ctx.font = fontStyle;
  ctx.direction = 'rtl';
  ctx.textAlign = 'right';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = options?.textColor || '#334155'; // slate-700

  const drawX = canvasWidthPx - 2 * dpr;
  lines.forEach((line, idx) => {
    const y = verticalPaddingPx + (idx + 0.5) * lineHeightPx;
    ctx.fillText(line, drawX, y);
  });

  return {
    dataUrl: canvas.toDataURL('image/png'),
    widthMm,
    heightMm,
  };
}

/**
 * Render 3 copies (BANK COPY, INSTITUTE COPY, STUDENT COPY) of a fee voucher onto a single page of jsPDF document.
 */
function renderVoucherToPdfPage(
  doc: jsPDF,
  voucher: FeeVoucher,
  context: PdfExportContext
) {
  const student = context.students.find((s) => s.id === voucher.studentId);
  const schoolClass = context.classes.find((c) => c.id === voucher.classId);
  const activeBank =
    context.bankAccounts.find((b) => b.active && b.isDefault) ||
    context.bankAccounts.find((b) => b.active);

  const copyDefinitions: Record<VoucherCopyType, { title: string }> = {
    bank: { title: VOUCHER_COPY_TITLES.bank },
    institute: { title: VOUCHER_COPY_TITLES.institute },
    student: { title: VOUCHER_COPY_TITLES.student },
  };
  const INK = VOUCHER_RGB.ink;
  const MUTED = VOUCHER_RGB.muted;
  const FILL = VOUCHER_RGB.fill;
  const setInk = () => doc.setTextColor(INK[0], INK[1], INK[2]);
  const setMuted = () => doc.setTextColor(MUTED[0], MUTED[1], MUTED[2]);
  const setLine = (w: number) => {
    doc.setDrawColor(VOUCHER_RGB.border[0], VOUCHER_RGB.border[1], VOUCHER_RGB.border[2]);
    doc.setLineWidth(w);
  };
  const setFill = () => doc.setFillColor(FILL[0], FILL[1], FILL[2]);

  const defaultOrder: VoucherCopyType[] = ['bank', 'institute', 'student'];
  const userOrder =
    context.copyOrder && context.copyOrder.length > 0
      ? context.copyOrder
      : defaultOrder;

  const selectedCopies =
    context.copiesToInclude && context.copiesToInclude.length > 0
      ? context.copiesToInclude
      : defaultOrder;

  // Filter in the order defined by userOrder
  const activeCopies = userOrder.filter((c) => selectedCopies.includes(c));
  const finalCopies = (activeCopies.length > 0 ? activeCopies : defaultOrder).map(
    (c) => copyDefinitions[c] || copyDefinitions.bank
  );

  const colWidth = 88;
  const colGap = 8;
  const leftMargin = 8;
  const topY = 8;

  finalCopies.forEach((copy, colIdx) => {
    const colX = leftMargin + colIdx * (colWidth + colGap);

    // Outer card border
    setLine(VOUCHER_LINE.card);
    doc.rect(colX, topY, colWidth, 194, 'D');

    // Copy badge: no background, black text, thin outline
    setLine(VOUCHER_LINE.rule);
    doc.rect(colX + 2, topY + 2, 34, 6, 'D');
    setInk();
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(VOUCHER_FONT.body);
    doc.text(copy.title, colX + 19, topY + 6.2, { align: 'center' });

    // Voucher number (top right of copy)
    doc.setFont('courier', 'bold');
    doc.setFontSize(VOUCHER_FONT.body);
    doc.text(voucher.voucherNo, colX + colWidth - 3, topY + 6.2, { align: 'right' });

    // Institute header & logo (logo unchanged)
    const addressStr = context.institute.address || '';
    const truncatedAddress = addressStr.length > 48 ? addressStr.substring(0, 46) + '...' : addressStr;
    const logoUrl = context.institute.logoUrl;
    const hasLogo = Boolean(logoUrl && logoUrl.trim().length > 0);
    let headerCenterX = colX + colWidth / 2;

    if (hasLogo) {
      try {
        const format = logoUrl.startsWith('data:image/jpeg') || logoUrl.startsWith('data:image/jpg') ? 'JPEG' : 'PNG';
        doc.addImage(logoUrl, format, colX + 3, topY + 9.5, 12, 12);
      } catch (e) {
        console.warn('Could not draw logo in voucher PDF copy:', e);
      }
      headerCenterX = colX + 16 + (colWidth - 18) / 2;
    }

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(VOUCHER_FONT.title);
    setInk();
    const instName = (context.institute.name || 'INSTITUTE').toUpperCase();
    const nameMax = hasLogo ? 30 : 38;
    const truncatedName = instName.length > nameMax ? instName.substring(0, nameMax - 2) + '..' : instName;
    doc.text(truncatedName, headerCenterX, topY + 13.5, { align: 'center' });

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(VOUCHER_FONT.small);
    setMuted();
    doc.text(truncatedAddress, headerCenterX, topY + 17.5, { align: 'center' });

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(VOUCHER_FONT.body);
    setInk();
    doc.text(`FEE VOUCHER • ${formatMonthName(voucher.month).toUpperCase()}`, headerCenterX, topY + 21.5, {
      align: 'center',
    });

    // Divider line
    setLine(VOUCHER_LINE.rule);
    doc.line(colX + 3, topY + 24, colX + colWidth - 3, topY + 24);

    // Student particulars: four rows, heading followed by value (same size as the institute title)
    const boxY = topY + 26;
    const rowPitch = 4.8;
    const boxH = rowPitch * 4 + 2;
    setFill();
    setLine(VOUCHER_LINE.rule);
    doc.rect(colX + 3, boxY, colWidth - 6, boxH, 'FD');

    const studentValues: Record<string, string> = {
      name: student?.name || 'Unknown',
      father: student?.fatherName || 'N/A',
      regNo: student?.regNo || 'N/A',
      class: schoolClass?.name || 'N/A',
    };
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(VOUCHER_FONT.title);
    const valueX = colX + 5 + Math.max(...VOUCHER_STUDENT_ROWS.map((r) => doc.getTextWidth(r.heading))) + 2;
    VOUCHER_STUDENT_ROWS.forEach((row, i) => {
      const y = boxY + 4.3 + i * rowPitch;
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(VOUCHER_FONT.title);
      setMuted();
      doc.text(row.heading, colX + 5, y);
      doc.setFont('helvetica', 'bold');
      setInk();
      // Cut by measured width so a long value stays inside the box.
      doc.text(truncatePdfText(doc, studentValues[row.key], colX + colWidth - 5 - valueX), valueX, y);
    });

    // Date row: no background
    const dateY = boxY + boxH + 1.5;
    setLine(VOUCHER_LINE.rule);
    doc.rect(colX + 3, dateY, colWidth - 6, 6, 'D');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(VOUCHER_FONT.body);
    setInk();
    doc.text(`Issue Date: ${voucher.issueDate}`, colX + 5, dateY + 4.2);
    doc.text(`Due Date: ${voucher.dueDate}`, colX + colWidth - 5, dateY + 4.2, { align: 'right' });

    const tableY = dateY + 8;

    // Particulars table header (no background)
    setLine(VOUCHER_LINE.rule);
    doc.rect(colX + 3, tableY, colWidth - 6, 5.5, 'D');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(VOUCHER_FONT.body);
    setInk();
    doc.text('Particulars', colX + 5, tableY + 3.9);
    doc.text(`Amount (${getCurrencyCode()})`, colX + colWidth - 5, tableY + 3.9, { align: 'right' });

    // Itemized Particulars Rows (all line items ordered strictly as defined in Settings module)
    const standardOrder: { kind: ParticularKind; defaultLabel: string }[] = [
      { kind: 'Tuition', defaultLabel: 'Tuition Fee' },
      { kind: 'Flex1', defaultLabel: 'Admission Fee' },
      { kind: 'Flex2', defaultLabel: 'Registration Fee' },
      { kind: 'Transport', defaultLabel: 'Transport Fee' },
      { kind: 'Fine', defaultLabel: 'Fine' },
      { kind: 'Flex3', defaultLabel: 'Exam Fee' },
      { kind: 'Flex4', defaultLabel: 'Other' },
      { kind: 'PreviousBalance', defaultLabel: 'Previous Balance' },
      { kind: 'Discount', defaultLabel: 'Discount in Fee' },
    ];

    const globalTemplates = (context.templates || [])
      .filter((t) => !t.studentId && !t.classId)
      .sort((a, b) => a.sortOrder - b.sortOrder);
    const classTemplates = (context.templates || []).filter(
      (t) => !t.studentId && t.classId === voucher.classId && (!t.month || t.month === voucher.month)
    );
    const studentTemplates = (context.templates || []).filter(
      (t) => t.studentId === student?.id && (!t.month || t.month === voucher.month)
    );

    // Build ordered list following globalTemplates sortOrder, ensuring strictly unique kinds
    const sortMap = new Map<ParticularKind, number>();
    globalTemplates.forEach((t) => sortMap.set(t.kind, t.sortOrder));
    classTemplates.forEach((t) => {
      if (t.sortOrder !== undefined) sortMap.set(t.kind, t.sortOrder);
    });
    studentTemplates.forEach((t) => {
      if (t.sortOrder !== undefined) sortMap.set(t.kind, t.sortOrder);
    });

    const orderedKinds: { kind: ParticularKind; defaultLabel: string }[] = standardOrder
      .slice()
      .sort((a, b) => {
        const orderA = sortMap.get(a.kind) ?? 99;
        const orderB = sortMap.get(b.kind) ?? 99;
        return orderA - orderB;
      });

    const itemsToRender: VoucherItem[] = orderedKinds.map((ordered) => {
      const existing = voucher.particulars.find((p) => p.kind === ordered.kind);
      const studentOverride = studentTemplates.find((t) => t.kind === ordered.kind);
      const classOverride = classTemplates.find((t) => t.kind === ordered.kind);
      const globalTpl = globalTemplates.find((t) => t.kind === ordered.kind);
      let label = studentOverride?.label || classOverride?.label || globalTpl?.label || (existing ? existing.label : ordered.defaultLabel);
      // Ensure Tuition Fee does not have (Class ...) appended
      if (ordered.kind === 'Tuition') {
        label = label.replace(/\s*\(Class[^)]*\)/gi, '').trim() || 'Tuition Fee';
      } else if (ordered.kind === 'Transport') {
        label = studentOverride?.label || classOverride?.label || globalTpl?.label || 'Transport Fee';
      }
      return {
        kind: ordered.kind,
        label,
        amount: existing ? existing.amount : 0,
      };
    });

    let itemY = tableY + 9.5;
    doc.setFontSize(VOUCHER_FONT.body);

    itemsToRender.forEach((item) => {
      setInk();
      doc.setFont('helvetica', 'normal');
      // Cut by measured width (not character count) so the label can never run into the amount.
      const amountStr = formatLineItemAmount(item.amount);
      const labelRoom = colWidth - 10 - doc.getTextWidth(amountStr) - 2;
      doc.text(truncatePdfText(doc, item.label, labelRoom), colX + 5, itemY);
      doc.text(amountStr, colX + colWidth - 5, itemY, { align: 'right' });

      doc.setDrawColor(VOUCHER_RGB.itemRule[0], VOUCHER_RGB.itemRule[1], VOUCHER_RGB.itemRule[2]);
      doc.setLineWidth(VOUCHER_LINE.rule);
      doc.line(colX + 3, itemY + 1.4, colX + colWidth - 3, itemY + 1.4);
      itemY += 4.8;
    });

    // Net due row (light fill)
    const netDueY = itemY + 1.5;
    setFill();
    setLine(VOUCHER_LINE.rule);
    doc.rect(colX + 3, netDueY, colWidth - 6, 6.5, 'FD');

    // Every voucher stores its own multiple; the school's setting is the only fallback (no invented default).
    const effectiveRoundingMultiple = voucher.roundingMultiple ?? context.roundingMultiple;
    if (effectiveRoundingMultiple === undefined) {
      throw new Error(`Voucher ${voucher.voucherNo} has no rounding multiple and no school setting was supplied.`);
    }
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(VOUCHER_FONT.title);
    setInk();
    doc.text('NET DUE AMOUNT:', colX + 5, netDueY + 4.6);
    doc.text(formatCurrency(voucher.netDue), colX + colWidth - 5, netDueY + 4.6, { align: 'right' });

    // Payable after due date: no background
    const payableAfterDueDate = voucher.netDue + getAppliedFineAmount(voucher, effectiveRoundingMultiple);
    const afterDueY = netDueY + 7.2;
    setLine(VOUCHER_LINE.rule);
    doc.rect(colX + 3, afterDueY, colWidth - 6, 6, 'D');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(VOUCHER_FONT.body);
    setInk();
    doc.text('PAYABLE AFTER DUE DATE:', colX + 5, afterDueY + 4.2);
    doc.text(formatCurrency(payableAfterDueDate), colX + colWidth - 5, afterDueY + 4.2, { align: 'right' });

    // Bank Details Box (with Left-to-Right English & Right-to-Left Instructions)
    const bankY = afterDueY + 7.8;
    const ltrInst = activeBank ? (activeBank.instructionsLtr || activeBank.instructionsLine1 || '').trim() : '';
    const rtlInst = activeBank ? (activeBank.instructionsRtl || activeBank.instructionsLine2 || '').trim() : '';
    const innerBankWidth = colWidth - 10;

    // Calculate wrapped English lines (prevent clipping)
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(VOUCHER_FONT.small);
    const ltrLines: string[] = ltrInst ? doc.splitTextToSize(ltrInst, innerBankWidth) : [];
    const ltrHeightMm = ltrLines.length * 3.2;

    // Render RTL text via high-DPI canvas to properly connect cursive-script ligatures and avoid corrupted glyphs
    const renderedRtl = rtlInst
      ? renderRtlTextToImage(rtlInst, innerBankWidth, { fontSizePt: 6.8, textColor: VOUCHER_HEX.ink })
      : null;
    const rtlHeightMm = renderedRtl ? renderedRtl.heightMm : 0;

    // Dynamic bank card box height
    let boxHeight = 11.5;
    const hasInstructions = ltrLines.length > 0 || renderedRtl !== null;
    if (hasInstructions) {
      boxHeight += 1.5; // space for divider line
      if (ltrLines.length > 0) {
        boxHeight += ltrHeightMm + 1.0;
      }
      if (renderedRtl) {
        boxHeight += rtlHeightMm + 1.2;
      }
    }

    setLine(VOUCHER_LINE.rule);
    doc.rect(colX + 3, bankY, colWidth - 6, boxHeight, 'D');

    if (activeBank) {
      setInk();
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(VOUCHER_FONT.body);
      doc.text(activeBank.bankName, colX + 5, bankY + 4.5);

      doc.setFont('helvetica', 'bold');
      doc.setFontSize(VOUCHER_FONT.body);
      doc.text(`A/C: ${activeBank.accountNumber}`, colX + colWidth - 5, bankY + 4.5, { align: 'right' });

      doc.setFont('helvetica', 'normal');
      doc.setFontSize(VOUCHER_FONT.small);
      setMuted();
      const titleStr = activeBank.title.length > 40 ? activeBank.title.substring(0, 38) + '...' : activeBank.title;
      doc.text(`Title: ${titleStr}`, colX + 5, bankY + 8.8);

      if (activeBank.branchCode) {
        doc.text(`Branch: ${activeBank.branchCode}`, colX + colWidth - 5, bankY + 8.8, { align: 'right' });
      }

      if (hasInstructions) {
        // Divider inside box
        setLine(VOUCHER_LINE.rule);
        doc.line(colX + 5, bankY + 10.5, colX + colWidth - 5, bankY + 10.5);

        let currentInstY = bankY + 13.8;

        // 1. Left-to-Right Instructions (English) - Full wrap without any clipping
        if (ltrLines.length > 0) {
          doc.setFont('helvetica', 'normal');
          doc.setFontSize(VOUCHER_FONT.small);
          setInk();
          ltrLines.forEach((line: string, idx: number) => {
            doc.text(line, colX + 5, currentInstY + idx * 3.2);
          });
          currentInstY += ltrHeightMm + 1.2;
        }

        // 2. Right-to-Left Instructions - High DPI Canvas Rasterization with native script shaping
        if (renderedRtl) {
          doc.addImage(
            renderedRtl.dataUrl,
            'PNG',
            colX + 5,
            currentInstY - 1.2,
            innerBankWidth,
            renderedRtl.heightMm
          );
        }
      }
    } else {
      doc.setFont('helvetica', 'italic');
      doc.setFontSize(VOUCHER_FONT.small);
      setMuted();
      doc.text('Payment can be made at the institute accounts office', colX + colWidth / 2, bankY + 7.5, {
        align: 'center',
      });
    }

    // QR code of the voucher number (Scan & Collect reads it). Sits in the free space above the stamps and
    // shrinks, or is left out, if a long bank note leaves less than 16 mm.
    {
      const qrBottom = topY + 179.5;
      const qrSize = Math.min(24, qrBottom - (bankY + boxHeight + 3));
      if (qrSize >= 16 && voucher.voucherNo) {
        const modules = qrModules(voucher.voucherNo).length;
        const cell = qrSize / modules;
        const qrX = colX + (colWidth - qrSize) / 2;
        const qrY = qrBottom - qrSize;
        doc.setFillColor(0, 0, 0);
        qrRuns(voucher.voucherNo).forEach((r) => {
          doc.rect(qrX + r.col * cell, qrY + r.row * cell, r.len * cell, cell, 'F');
        });
      }
    }

    // Signatures
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(VOUCHER_FONT.small);
    setMuted();
    setLine(VOUCHER_LINE.rule);

    const sigHalf = colWidth / 2;
    doc.line(colX + 5, topY + 186, colX + sigHalf - 8, topY + 186);
    doc.text('Bank Stamp', colX + (sigHalf - 3) / 2 + 2, topY + 189.5, { align: 'center' });

    doc.line(colX + sigHalf + 8, topY + 186, colX + colWidth - 5, topY + 186);
    doc.text('Accounts Office', colX + sigHalf + (sigHalf - 3) / 2, topY + 189.5, { align: 'center' });

    // Tear-off line in the gap before the next copy
    if (colIdx < finalCopies.length - 1) {
      const tearX = colX + colWidth + colGap / 2;
      doc.setDrawColor(VOUCHER_RGB.tear[0], VOUCHER_RGB.tear[1], VOUCHER_RGB.tear[2]);
      doc.setLineWidth(0.3);
      doc.setLineDashPattern([1.6, 1.4], 0);
      doc.line(tearX, 3, tearX, 207);
      doc.setLineDashPattern([], 0);
    }
  });
}

/**
 * Generate a single jsPDF instance for a single voucher
 */
export function buildVoucherPdf(voucher: FeeVoucher, context: PdfExportContext): jsPDF {
  const doc = new jsPDF({
    orientation: 'landscape',
    unit: 'mm',
    format: 'a4',
  });
  renderVoucherToPdfPage(doc, voucher, context);
  return doc;
}

/**
 * Export a single fee voucher as a PDF file
 */
export async function exportSingleFeeVoucherPdf(
  voucher: FeeVoucher,
  context: PdfExportContext,
  filename?: string
) {
  if (context.institute.logoUrl && !context.institute.logoUrl.startsWith('data:image/')) {
    const loadedLogo = await preloadImageForPdf(context.institute.logoUrl);
    if (loadedLogo) {
      context = { ...context, institute: { ...context.institute, logoUrl: loadedLogo } };
    }
  }

  const doc = buildVoucherPdf(voucher, context);
  const student = context.students.find((s) => s.id === voucher.studentId);
  const studentNameClean = (student?.name || 'Student').replace(/[^a-zA-Z0-9_-]/g, '_');
  const cleanVoucherNo = voucher.voucherNo.replace(/[^a-zA-Z0-9_-]/g, '_');
  const finalFilename = filename || `Fee_Voucher_${cleanVoucherNo}_${studentNameClean}.pdf`;
  doc.save(finalFilename);
}

/**
 * Print a single fee voucher directly via clean PDF stream (matching the Print Ledger implementation)
 */
export async function printFeeVoucherPdf(
  voucher: FeeVoucher,
  context: PdfExportContext
) {
  if (context.institute.logoUrl && !context.institute.logoUrl.startsWith('data:image/')) {
    const loadedLogo = await preloadImageForPdf(context.institute.logoUrl);
    if (loadedLogo) {
      context = { ...context, institute: { ...context.institute, logoUrl: loadedLogo } };
    }
  }

  const doc = buildVoucherPdf(voucher, context);
  doc.autoPrint();
  const blob = doc.output('blob');
  const blobUrl = URL.createObjectURL(blob);

  // Hidden print iframe
  const iframe = document.createElement('iframe');
  iframe.id = `pdf-voucher-print-iframe-${Date.now()}`;
  iframe.style.position = 'fixed';
  iframe.style.right = '0';
  iframe.style.bottom = '0';
  iframe.style.width = '0';
  iframe.style.height = '0';
  iframe.style.border = '0';
  iframe.style.opacity = '0';
  iframe.style.pointerEvents = 'none';
  iframe.src = blobUrl;
  document.body.appendChild(iframe);

  iframe.onload = () => {
    try {
      iframe.contentWindow?.focus();
      iframe.contentWindow?.print();
    } catch (e) {
      console.warn('Iframe printing was blocked, opening PDF in new window:', e);
      window.open(blobUrl, '_blank');
    }
  };

  // Revoke object URL after delay
  setTimeout(() => {
    try {
      if (document.body.contains(iframe)) {
        document.body.removeChild(iframe);
      }
      URL.revokeObjectURL(blobUrl);
    } catch {
      // ignore
    }
  }, 120000);
}

/**
 * Export selected vouchers as a single combined multi-page PDF document
 */
export async function exportSingleCombinedPdf(
  vouchers: FeeVoucher[],
  context: PdfExportContext,
  filename = 'Fee_Vouchers.pdf'
) {
  if (vouchers.length === 0) return;

  if (context.institute.logoUrl && !context.institute.logoUrl.startsWith('data:image/')) {
    const loadedLogo = await preloadImageForPdf(context.institute.logoUrl);
    if (loadedLogo) {
      context = { ...context, institute: { ...context.institute, logoUrl: loadedLogo } };
    }
  }

  const doc = new jsPDF({
    orientation: 'landscape',
    unit: 'mm',
    format: 'a4',
  });

  vouchers.forEach((v, index) => {
    if (index > 0) {
      doc.addPage('a4', 'landscape');
    }
    renderVoucherToPdfPage(doc, v, context);
  });

  doc.save(filename);
}

/**
 * Export selected vouchers as individual PDFs inside a ZIP archive
 */
export async function exportZipIndividualPdfs(
  vouchers: FeeVoucher[],
  context: PdfExportContext,
  zipFilename = 'Fee_Vouchers_Archive.zip'
) {
  if (vouchers.length === 0) return;

  if (context.institute.logoUrl && !context.institute.logoUrl.startsWith('data:image/')) {
    const loadedLogo = await preloadImageForPdf(context.institute.logoUrl);
    if (loadedLogo) {
      context = { ...context, institute: { ...context.institute, logoUrl: loadedLogo } };
    }
  }

  const zip = new JSZip();

  vouchers.forEach((v) => {
    const student = context.students.find((s) => s.id === v.studentId);
    const studentNameClean = (student?.name || 'Student').replace(/[^a-zA-Z0-9_-]/g, '_');
    const pdfDoc = buildVoucherPdf(v, context);

    const pdfArrayBuffer = pdfDoc.output('arraybuffer');
    const singlePdfName = `Voucher_${v.voucherNo}_${studentNameClean}.pdf`;
    zip.file(singlePdfName, pdfArrayBuffer);
  });

  const zipBlob = await zip.generateAsync({ type: 'blob' });

  // Trigger browser download
  const downloadUrl = URL.createObjectURL(zipBlob);
  const link = document.createElement('a');
  link.href = downloadUrl;
  link.download = zipFilename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(downloadUrl);
}

export interface StudentLedgerPdfEntry {
  serialNo: number;
  month: string;
  monthLabel: string;
  voucherNo: string;
  collectionDate: string;
  txnNo: string;
  paymentMode: string;
  /** Every payment on the voucher, oldest first. With two or more, each is printed on its own sub-row. */
  payments?: { date: string; txnNo: string; paymentMode: string; referenceNo?: string; amount: number }[];
  total: number;
  deposit: number;
  balance: number;
  status: string;
}

/**
 * Build the jsPDF document instance for the Student Fee Collections & Billing Ledger
 */
export function generateStudentFeeLedgerDoc(
  student: Student,
  studentClass: SchoolClass | undefined,
  entries: StudentLedgerPdfEntry[],
  summary: StudentLedgerSummary,
  context: PdfExportContext
): jsPDF {
  const doc = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: 'a4',
  });

  const pageWidth = 210;
  const pageHeight = 297;
  const margin = 12;
  const contentWidth = pageWidth - margin * 2;
  let y = margin;

  // 1. Institute Header & Logo
  const logoUrl = context.institute.logoUrl;
  const hasLogo = Boolean(logoUrl && logoUrl.trim().length > 0);

  if (hasLogo) {
    try {
      const format = logoUrl.startsWith('data:image/jpeg') || logoUrl.startsWith('data:image/jpg') ? 'JPEG' : 'PNG';
      doc.addImage(logoUrl, format, margin, y, 14, 14);
    } catch (e) {
      console.warn('Could not render logo in Ledger PDF:', e);
    }
  }

  const textStartX = hasLogo ? margin + 18 : margin;

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(15);
  doc.setTextColor(15, 23, 42); // slate-900
  doc.text((context.institute.name || 'INSTITUTE NAME').toUpperCase(), textStartX, y + 4.5);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.5);
  doc.setTextColor(100, 116, 139);
  const subDetails = [
    context.institute.address,
    context.institute.phone ? `Phone: ${context.institute.phone}` : '',
    context.institute.email ? `Email: ${context.institute.email}` : '',
    context.institute.regNo ? `Reg #: ${context.institute.regNo}` : '',
  ]
    .filter(Boolean)
    .join('  •  ');
  doc.text(subDetails, textStartX, y + 9.5);
  y += 16;

  // 2. Document Title Banner
  doc.setFillColor(248, 250, 252); // slate-50
  doc.setDrawColor(226, 232, 240); // slate-200
  doc.rect(margin, y, contentWidth, 8.5, 'FD');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.5);
  doc.setTextColor(30, 41, 59); // slate-800
  doc.text('STUDENT FEE COLLECTIONS & BILLING LEDGER STATEMENT', margin + 3, y + 5.5);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.5);
  doc.setTextColor(100, 116, 139);
  const printedDateStr = `Generated: ${new Date().toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' })}`;
  doc.text(printedDateStr, pageWidth - margin - 3, y + 5.5, { align: 'right' });
  y += 12.5;

  // 3. Student Information Card
  doc.setFillColor(248, 250, 252); // slate-50
  doc.setDrawColor(226, 232, 240); // slate-200
  doc.rect(margin, y, contentWidth, 24, 'FD');

  // Row 1
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.5);
  doc.setTextColor(100, 116, 139);
  doc.text('Student Name:', margin + 4, y + 5);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9);
  doc.setTextColor(15, 23, 42);
  doc.text(student.name, margin + 26, y + 5);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.5);
  doc.setTextColor(100, 116, 139);
  doc.text('Registration #:', margin + 95, y + 5);
  doc.setFont('courier', 'bold');
  doc.setFontSize(9);
  doc.setTextColor(15, 118, 110);
  doc.text(student.regNo, margin + 117, y + 5);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.5);
  doc.setTextColor(100, 116, 139);
  doc.text('Class / Section:', margin + 145, y + 5);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9);
  doc.setTextColor(15, 23, 42);
  doc.text(studentClass?.name || 'N/A', margin + 167, y + 5);

  // Row 2
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.5);
  doc.setTextColor(100, 116, 139);
  doc.text('Father Name:', margin + 4, y + 11);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5);
  doc.setTextColor(15, 23, 42);
  doc.text(student.fatherName || 'N/A', margin + 26, y + 11);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.5);
  doc.setTextColor(100, 116, 139);
  doc.text('Contact Phone:', margin + 95, y + 11);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5);
  doc.setTextColor(15, 23, 42);
  doc.text(student.fatherPhone || 'N/A', margin + 117, y + 11);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.5);
  doc.setTextColor(100, 116, 139);
  doc.text('Status:', margin + 145, y + 11);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5);
  doc.setTextColor(student.status === 'Active' ? 16 : 185, student.status === 'Active' ? 185 : 28, student.status === 'Active' ? 129 : 28);
  doc.text(student.status, margin + 167, y + 11);

  // Row 3
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.5);
  doc.setTextColor(100, 116, 139);
  doc.text('Discount / Mo:', margin + 4, y + 17);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5);
  doc.setTextColor(15, 23, 42);
  doc.text(student.monthlyDiscount > 0 ? formatCurrency(student.monthlyDiscount) : 'None', margin + 26, y + 17);

  y += 27;

  // 4. Financial Summary Cards
  const totalBilled = summary.billed;
  const totalDeposited = summary.deposited;
  const totalBalance = summary.outstanding;
  const collectionPct = summary.recoveryRate;
  const overdueMonthsCount = summary.unpaidMonths;

  const cardWidth = (contentWidth - 12) / 5;
  const cards = [
    { label: 'TOTAL BILLED', val: formatCurrency(totalBilled), sub: `${entries.length} Cycles`, color: [15, 23, 42] },
    { label: 'TOTAL DEPOSITED', val: formatCurrency(totalDeposited), sub: 'Collected Fee', color: [4, 120, 87] },
    { label: 'CURRENT BALANCE', val: formatCurrency(totalBalance), sub: totalBalance > 0 ? 'Outstanding' : summary.writtenOff > 0 ? 'Settled (after write-off)' : 'Settled', color: totalBalance > 0 ? [225, 29, 72] : [4, 120, 87] },
    { label: 'RECOVERY RATE', val: `${collectionPct}%`, sub: 'Settlement Ratio', color: [15, 118, 110] },
    {
      label: 'UNPAID MONTHS',
      val: `${overdueMonthsCount} Month${overdueMonthsCount !== 1 ? 's' : ''}`,
      sub: overdueMonthsCount > 0 ? 'Non-Zero Due' : 'All Clear',
      color: overdueMonthsCount > 0 ? [225, 29, 72] : [4, 120, 87],
    },
  ];

  cards.forEach((c, idx) => {
    const cx = margin + idx * (cardWidth + 3);
    doc.setFillColor(248, 250, 252);
    doc.setDrawColor(226, 232, 240);
    doc.rect(cx, y, cardWidth, 15, 'FD');

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(6);
    doc.setTextColor(100, 116, 139);
    doc.text(c.label, cx + 2.5, y + 4.5);

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.5);
    doc.setTextColor(c.color[0], c.color[1], c.color[2]);
    doc.text(c.val, cx + 2.5, y + 9.5);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(5.5);
    doc.setTextColor(148, 163, 184);
    doc.text(c.sub, cx + 2.5, y + 13);
  });

  y += 20;

  // 5. Table Header
  const colDefs = [
    { title: 'SR #', width: 12, align: 'center' },
    { title: 'FEE MONTH', width: 28, align: 'left' },
    { title: 'VOUCHER #', width: 26, align: 'left' },
    { title: 'DATE', width: 22, align: 'left' },
    { title: 'PAYMENT MODE', width: 28, align: 'left' },
    { title: `TOTAL (${getCurrencyCode()})`, width: 23, align: 'right' },
    { title: `DEPOSIT (${getCurrencyCode()})`, width: 23, align: 'right' },
    { title: `BALANCE (${getCurrencyCode()})`, width: 24, align: 'right' },
  ];

  const drawTableHeader = (curY: number) => {
    doc.setFillColor(71, 85, 105); // slate-600 (lighter header)
    doc.rect(margin, curY, contentWidth, 7, 'F');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7);
    doc.setTextColor(255, 255, 255);

    let curX = margin;
    colDefs.forEach((col) => {
      if (col.align === 'right') {
        doc.text(col.title, curX + col.width - 2, curY + 4.5, { align: 'right' });
      } else if (col.align === 'center') {
        doc.text(col.title, curX + col.width / 2, curY + 4.5, { align: 'center' });
      } else {
        doc.text(col.title, curX + 2, curY + 4.5);
      }
      curX += col.width;
    });
  };

  drawTableHeader(y);
  y += 7;

  // 6. Table Rows
  entries.forEach((e, idx) => {
    if (y > pageHeight - 35) {
      doc.addPage('a4', 'portrait');
      y = margin;
      drawTableHeader(y);
      y += 7;
    }

    const isEven = idx % 2 === 0;
    doc.setFillColor(isEven ? 255 : 248, isEven ? 255 : 250, isEven ? 255 : 252);
    doc.rect(margin, y, contentWidth, 6.5, 'F');

    doc.setDrawColor(226, 232, 240);
    doc.line(margin, y + 6.5, margin + contentWidth, y + 6.5);

    let curX = margin;

    // Col 1: Serial #
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7);
    doc.setTextColor(100, 116, 139);
    doc.text(String(e.serialNo), curX + colDefs[0].width / 2, y + 4.5, { align: 'center' });
    curX += colDefs[0].width;

    // Col 2: Fee Month
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.5);
    doc.setTextColor(15, 23, 42);
    doc.text(e.monthLabel, curX + 2, y + 4.5);
    curX += colDefs[1].width;

    // Col 3: Voucher #
    doc.setFont('courier', 'bold');
    doc.setFontSize(7.5);
    doc.setTextColor(15, 118, 110);
    doc.text(e.voucherNo, curX + 2, y + 4.5);
    curX += colDefs[2].width;

    // Col 4: Date
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7);
    doc.setTextColor(100, 116, 139);
    const multi = (e.payments?.length || 0) >= 2;
    doc.text(multi ? `${e.payments!.length} payments` : e.collectionDate, curX + 2, y + 4.5);
    curX += colDefs[3].width;

    // Col 5: Payment Mode
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7);
    doc.setTextColor(71, 85, 105);
    const modeStr = multi ? 'Multiple' : e.deposit > 0 ? (paymentModeText(e.paymentMode) || 'Paid') : 'Pending';
    doc.text(modeStr, curX + 2, y + 4.5);
    curX += colDefs[4].width;

    // Col 6: Total
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.5);
    doc.setTextColor(15, 23, 42);
    doc.text(formatCurrency(e.total), curX + colDefs[5].width - 2, y + 4.5, { align: 'right' });
    curX += colDefs[5].width;

    // Col 7: Deposit
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.5);
    doc.setTextColor(4, 120, 87);
    doc.text(e.deposit > 0 ? formatCurrency(e.deposit) : '—', curX + colDefs[6].width - 2, y + 4.5, { align: 'right' });
    curX += colDefs[6].width;

    // Col 8: Balance
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.5);
    doc.setTextColor(e.balance > 0 ? 225 : 4, e.balance > 0 ? 29 : 120, e.balance > 0 ? 72 : 87);
    doc.text(formatCurrency(e.balance), curX + colDefs[7].width - 2, y + 4.5, { align: 'right' });

    y += 6.5;

    // One sub-row per payment when a voucher was paid in more than one go.
    if (multi) {
      const subX3 = margin + colDefs[0].width + colDefs[1].width; // voucher column: receipt number
      const subX4 = subX3 + colDefs[2].width; // date
      const subX5 = subX4 + colDefs[3].width; // mode
      const depositRight = margin + contentWidth - colDefs[7].width - 2;
      e.payments!.forEach((pay) => {
        if (y > pageHeight - 35) {
          doc.addPage('a4', 'portrait');
          y = margin;
          drawTableHeader(y);
          y += 7;
        }
        doc.setFillColor(241, 245, 249);
        doc.rect(margin, y, contentWidth, 5.5, 'F');
        doc.setDrawColor(226, 232, 240);
        doc.line(margin, y + 5.5, margin + contentWidth, y + 5.5);
        doc.setFont('courier', 'normal');
        doc.setFontSize(6.6);
        doc.setTextColor(71, 85, 105);
        doc.text(truncatePdfText(doc, pay.txnNo || '—', colDefs[2].width - 3), subX3 + 4, y + 3.9);
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(6.8);
        doc.text(pay.date, subX4 + 2, y + 3.9);
        const payMode = `${paymentModeText(pay.paymentMode) || 'Paid'}${pay.referenceNo ? ` · ${pay.referenceNo}` : ''}`;
        doc.text(truncatePdfText(doc, payMode, colDefs[4].width - 3), subX5 + 2, y + 3.9);
        doc.setFont('helvetica', 'bold');
        doc.setTextColor(4, 120, 87);
        doc.text(formatCurrency(pay.amount), depositRight, y + 3.9, { align: 'right' });
        y += 5.5;
      });
    }
  });

  // Table Totals Footer
  doc.setFillColor(241, 245, 249); // slate-100
  doc.rect(margin, y, contentWidth, 7, 'F');
  doc.setDrawColor(203, 213, 225);
  doc.line(margin, y, margin + contentWidth, y);
  doc.line(margin, y + 7, margin + contentWidth, y + 7);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.5);
  doc.setTextColor(15, 23, 42);
  doc.text('TOTAL (CARRIED BALANCES COUNTED ONCE):', margin + 4, y + 4.5);

  const totalColX = margin + colDefs[0].width + colDefs[1].width + colDefs[2].width + colDefs[3].width + colDefs[4].width;
  doc.text(formatCurrency(totalBilled), totalColX + colDefs[5].width - 2, y + 4.5, { align: 'right' });

  doc.setTextColor(4, 120, 87);
  doc.text(formatCurrency(totalDeposited), totalColX + colDefs[5].width + colDefs[6].width - 2, y + 4.5, { align: 'right' });

  doc.setTextColor(totalBalance > 0 ? 225 : 4, totalBalance > 0 ? 29 : 120, totalBalance > 0 ? 72 : 87);
  doc.text(formatCurrency(totalBalance), margin + contentWidth - 2, y + 4.5, { align: 'right' });

  y += 7;
  if (summary.writtenOff > 0) {
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7);
    doc.setTextColor(146, 64, 14);
    doc.text(
      `Billed ${formatCurrency(totalBilled)} - Paid ${formatCurrency(totalDeposited)} - Written off ${formatCurrency(summary.writtenOff)} = Outstanding ${formatCurrency(totalBalance)}`,
      margin + contentWidth - 2,
      y + 4.5,
      { align: 'right' }
    );
  }
  y += 11;

  // 7. Signature & Verification Stamps
  if (y > pageHeight - 30) {
    doc.addPage('a4', 'portrait');
    y = margin + 15;
  }

  const sigWidth = 50;
  // Left: Prepared By
  doc.setDrawColor(148, 163, 184);
  doc.setLineWidth(0.3);
  doc.line(margin + 10, y + 8, margin + 10 + sigWidth, y + 8);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7);
  doc.setTextColor(100, 116, 139);
  doc.text('Prepared / Verified By', margin + 10 + sigWidth / 2, y + 12, { align: 'center' });

  // Right: Accounts Officer
  const rightSigX = pageWidth - margin - sigWidth - 10;
  doc.line(rightSigX, y + 8, rightSigX + sigWidth, y + 8);
  doc.text('Authorized Signatory / Stamp', rightSigX + sigWidth / 2, y + 12, { align: 'center' });

  // Bottom Notice
  doc.setFont('helvetica', 'italic');
  doc.setFontSize(6.5);
  doc.setTextColor(148, 163, 184);
  doc.text(
    'This is a system-generated official fee collections and billing ledger statement. Any discrepancies should be reported to the accounts department.',
    pageWidth / 2,
    pageHeight - 6,
    { align: 'center' }
  );

  return doc;
}

/**
 * Generate and download an official Student Fee Collections & Billing Ledger PDF Statement
 */
export async function exportStudentFeeLedgerPdf(
  student: Student,
  studentClass: SchoolClass | undefined,
  entries: StudentLedgerPdfEntry[],
  summary: StudentLedgerSummary,
  context: PdfExportContext,
  filename?: string
) {
  if (context.institute.logoUrl && !context.institute.logoUrl.startsWith('data:image/')) {
    const loadedLogo = await preloadImageForPdf(context.institute.logoUrl);
    if (loadedLogo) {
      context = { ...context, institute: { ...context.institute, logoUrl: loadedLogo } };
    }
  }

  const doc = generateStudentFeeLedgerDoc(student, studentClass, entries, summary, context);
  const cleanRegNo = student.regNo.replace(/[^a-zA-Z0-9_-]/g, '_');
  const finalFilename = filename || `Fee_Collections_${cleanRegNo}.pdf`;
  doc.save(finalFilename);
}

/**
 * Print the official Student Fee Collections & Billing Ledger PDF Statement
 */
export async function printStudentFeeLedgerPdf(
  student: Student,
  studentClass: SchoolClass | undefined,
  entries: StudentLedgerPdfEntry[],
  summary: StudentLedgerSummary,
  context: PdfExportContext
) {
  if (context.institute.logoUrl && !context.institute.logoUrl.startsWith('data:image/')) {
    const loadedLogo = await preloadImageForPdf(context.institute.logoUrl);
    if (loadedLogo) {
      context = { ...context, institute: { ...context.institute, logoUrl: loadedLogo } };
    }
  }

  const doc = generateStudentFeeLedgerDoc(student, studentClass, entries, summary, context);
  doc.autoPrint();
  const blob = doc.output('blob');
  const blobUrl = URL.createObjectURL(blob);

  // Hidden print iframe
  const iframe = document.createElement('iframe');
  iframe.id = `pdf-print-iframe-${Date.now()}`;
  iframe.style.position = 'fixed';
  iframe.style.right = '0';
  iframe.style.bottom = '0';
  iframe.style.width = '0';
  iframe.style.height = '0';
  iframe.style.border = '0';
  iframe.style.opacity = '0';
  iframe.style.pointerEvents = 'none';
  iframe.src = blobUrl;
  document.body.appendChild(iframe);

  iframe.onload = () => {
    try {
      iframe.contentWindow?.focus();
      iframe.contentWindow?.print();
    } catch (e) {
      console.warn('Iframe printing was blocked, opening PDF in new window:', e);
      window.open(blobUrl, '_blank');
    }
  };

  // Revoke object URL after delay
  setTimeout(() => {
    try {
      if (document.body.contains(iframe)) {
        document.body.removeChild(iframe);
      }
      URL.revokeObjectURL(blobUrl);
    } catch {
      // ignore
    }
  }, 120000);
}

export interface OutstandingArrearsPdfRow {
  regNo: string;
  name: string;
  status: string;
  className: string;
  fatherName?: string;
  fatherPhone?: string;
  unpaidMonthsCount: number;
  /** Months with balance whose due date has not passed yet (shown as "+N not due"). */
  notYetDueCount: number;
  oldestUnpaidMonth: string;
  totalOutstanding: number;
  fineSincePayment?: number;
}

/**
 * Build the jsPDF document instance for the Student Unpaid Fee Arrears Audit report
 */
export function buildOutstandingArrearsDoc(
  rows: OutstandingArrearsPdfRow[],
  context: PdfExportContext,
  monthLabel: string,
  asOfLabel?: string
): jsPDF {
  const doc = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: 'a4',
  });

  const pageWidth = 210;
  const pageHeight = 297;
  const margin = 12;
  const contentWidth = pageWidth - margin * 2; // 186 mm
  let y = margin;

  // 1. Institute Header & Logo
  const logoUrl = context.institute.logoUrl;
  const hasLogo = Boolean(logoUrl && logoUrl.trim().length > 0);

  if (hasLogo) {
    try {
      const format = logoUrl.startsWith('data:image/jpeg') || logoUrl.startsWith('data:image/jpg') ? 'JPEG' : 'PNG';
      doc.addImage(logoUrl, format, margin, y, 14, 14);
    } catch (e) {
      console.warn('Could not render logo in Outstanding Arrears PDF:', e);
    }
  }

  const textStartX = hasLogo ? margin + 17 : margin;

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(13.5);
  doc.setTextColor(15, 23, 42); // slate-900
  doc.text((context.institute.name || 'INSTITUTE NAME').toUpperCase(), textStartX, y + 4.2);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.2);
  doc.setTextColor(100, 116, 139);
  const subDetails = [
    context.institute.address,
    context.institute.phone ? `Phone: ${context.institute.phone}` : '',
    context.institute.email ? `Email: ${context.institute.email}` : '',
    context.institute.regNo ? `Reg #: ${context.institute.regNo}` : '',
  ]
    .filter(Boolean)
    .join('   •   ');
  doc.text(subDetails, textStartX, y + 8.8);

  // Right Header: report title (same row as the school name) with the report date under it
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.5);
  doc.setTextColor(30, 41, 59);
  doc.text('UNPAID FEE REPORT', pageWidth - margin, y + 4.2, { align: 'right' });
  if (asOfLabel) {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.2);
    doc.setTextColor(71, 85, 105);
    doc.text(`Report date: ${asOfLabel}`, pageWidth - margin, y + 8.8, { align: 'right' });
  }

  y += 16;

  // Header bottom divider
  doc.setDrawColor(226, 232, 240);
  doc.setLineWidth(0.35);
  doc.line(margin, y, margin + contentWidth, y);
  y += 3.5;

  // 2. Compute Summary Metrics
  const totalOut = rows.reduce((s, r) => s + r.totalOutstanding, 0);
  const chronicDefaulters = rows.filter((r) => r.unpaidMonthsCount >= 3).length;



  // 4. Executive KPI Ribbon (4 Metric Cards)
  const kpiBoxHeight = 10;
  const kpiGap = 2.5;
  const kpiBoxWidth = (contentWidth - kpiGap * 3) / 4; // ~44.6mm each

  // Card 1: Total Defaulters
  doc.setFillColor(255, 255, 255);
  doc.setDrawColor(226, 232, 240);
  doc.rect(margin, y, kpiBoxWidth, kpiBoxHeight, 'FD');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(5.8);
  doc.setTextColor(100, 116, 139);
  doc.text('DEFAULTER STUDENTS', margin + 2.5, y + 3.8);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5);
  doc.setTextColor(15, 23, 42);
  doc.text(`${rows.length} Students`, margin + 2.5, y + 8);

  // Card 2: Billing Month
  const kpi2X = margin + kpiBoxWidth + kpiGap;
  doc.setFillColor(255, 255, 255);
  doc.rect(kpi2X, y, kpiBoxWidth, kpiBoxHeight, 'FD');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(5.8);
  doc.setTextColor(100, 116, 139);
  doc.text('BILLING PERIOD', kpi2X + 2.5, y + 3.8);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5);
  doc.setTextColor(15, 23, 42);
  doc.text(monthLabel, kpi2X + 2.5, y + 8);

  // Card 3: Chronic Defaulters (>= 3 mos)
  const kpi3X = kpi2X + kpiBoxWidth + kpiGap;
  doc.setFillColor(chronicDefaulters > 0 ? 255 : 255, chronicDefaulters > 0 ? 247 : 255, chronicDefaulters > 0 ? 237 : 255); // amber-50 or white
  doc.setDrawColor(chronicDefaulters > 0 ? 254 : 226, chronicDefaulters > 0 ? 215 : 232, chronicDefaulters > 0 ? 170 : 240); // amber-200
  doc.rect(kpi3X, y, kpiBoxWidth, kpiBoxHeight, 'FD');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(5.8);
  doc.setTextColor(chronicDefaulters > 0 ? 180 : 100, chronicDefaulters > 0 ? 83 : 116, chronicDefaulters > 0 ? 9 : 139);
  doc.text('HIGH RISK (>= 3 MOS)', kpi3X + 2.5, y + 3.8);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5);
  doc.setTextColor(chronicDefaulters > 0 ? 217 : 100, chronicDefaulters > 0 ? 119 : 116, chronicDefaulters > 0 ? 6 : 139);
  doc.text(`${chronicDefaulters} Students`, kpi3X + 2.5, y + 8);

  // Card 4: Total Arrears
  const kpi4X = kpi3X + kpiBoxWidth + kpiGap;
  doc.setFillColor(255, 241, 242); // rose-50
  doc.setDrawColor(254, 205, 211); // rose-200
  doc.rect(kpi4X, y, kpiBoxWidth, kpiBoxHeight, 'FD');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(5.8);
  doc.setTextColor(190, 18, 60);
  doc.text('TOTAL NET ARREARS', kpi4X + 2.5, y + 3.8);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5);
  doc.setTextColor(225, 29, 72);
  doc.text(formatCurrency(totalOut), kpi4X + 2.5, y + 8);

  y += kpiBoxHeight + 4;

  // 5. Table Configuration
  const colDefs = [
    { title: 'STUDENT INFO', width: 52, align: 'left' as const },
    { title: 'CLASS', width: 18, align: 'left' as const },
    { title: 'STATUS', width: 22, align: 'left' as const },
    { title: 'FATHER NAME & CONTACT', width: 36, align: 'left' as const },
    { title: 'MONTHS UNPAID', width: 32, align: 'left' as const },
    { title: 'ARREARS', width: 26, align: 'right' as const },
  ];
  // 52 + 18 + 22 + 36 + 32 + 26 = 186 mm

  const tableHeaderHeight = 7.2;

  const drawTableHeader = (curY: number) => {
    doc.setFillColor(30, 41, 59); // slate-800
    doc.rect(margin, curY, contentWidth, tableHeaderHeight, 'F');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(6.8);
    doc.setTextColor(255, 255, 255);
    let curX = margin;
    colDefs.forEach((col) => {
      if (col.align === 'right') {
        doc.text(col.title, curX + col.width - 2.5, curY + 4.8, { align: 'right' });
      } else {
        doc.text(col.title, curX + 2.5, curY + 4.8);
      }
      curX += col.width;
    });
  };

  const drawRunningHeader = () => {
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8);
    doc.setTextColor(30, 41, 59);
    const subTitle = truncatePdfText(
      doc,
      `${context.institute.name || 'INSTITUTE NAME'}   •   UNPAID FEE REPORT (${monthLabel.toUpperCase()}) (Continued)`,
      contentWidth - 60
    );
    doc.text(subTitle, margin, margin + 4);

    if (asOfLabel) {
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(6.8);
      doc.setTextColor(100, 116, 139);
      doc.text(`Report date: ${asOfLabel}`, pageWidth - margin, margin + 4, { align: 'right' });
    }

    doc.setDrawColor(226, 232, 240);
    doc.setLineWidth(0.3);
    doc.line(margin, margin + 6.5, margin + contentWidth, margin + 6.5);
  };

  drawTableHeader(y);
  y += tableHeaderHeight;

  // 6. Data Rows
  const rowH = 10.5;

  if (rows.length === 0) {
    doc.setFillColor(255, 255, 255);
    doc.rect(margin, y, contentWidth, 14, 'F');
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.setTextColor(4, 120, 87);
    doc.text('Outstanding Arrears Cleared! No student fee defaulters recorded for this period.', pageWidth / 2, y + 8.5, {
      align: 'center',
    });
    y += 14;
  } else {
    rows.forEach((r, idx) => {
      if (y + rowH > pageHeight - 22) {
        doc.addPage('a4', 'portrait');
        drawRunningHeader();
        y = margin + 9.5;
        drawTableHeader(y);
        y += tableHeaderHeight;
      }

      const isEven = idx % 2 === 0;
      doc.setFillColor(isEven ? 255 : 248, isEven ? 255 : 250, isEven ? 255 : 252);
      doc.rect(margin, y, contentWidth, rowH, 'F');
      doc.setDrawColor(226, 232, 240);
      doc.setLineWidth(0.2);
      doc.line(margin, y + rowH, margin + contentWidth, y + rowH);

      let curX = margin;

      // Col 0: Student Info (name, Reg #)
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(7.5);
      doc.setTextColor(15, 23, 42);
      doc.text(truncatePdfText(doc, r.name, colDefs[0].width - 5), curX + 2.5, y + 4.2);
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(6.3);
      doc.setTextColor(100, 116, 139);
      doc.text(truncatePdfText(doc, `Reg #: ${r.regNo}`, colDefs[0].width - 5), curX + 2.5, y + 7.8);
      curX += colDefs[0].width;

      // Col 1: Class
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(7.2);
      doc.setTextColor(51, 65, 85);
      doc.text(truncatePdfText(doc, r.className, colDefs[1].width - 4), curX + 2.5, y + 5.5);
      curX += colDefs[1].width;

      // Col 2: Status
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(6.6);
      const st = r.status;
      if (st === 'Active') doc.setTextColor(4, 120, 87);
      else if (st === 'Graduated') doc.setTextColor(67, 56, 202);
      else if (st === 'Withdrawn') doc.setTextColor(190, 18, 60);
      else if (st === 'Auto-Deactivated') doc.setTextColor(180, 83, 9);
      else doc.setTextColor(100, 116, 139);
      doc.text(truncatePdfText(doc, st, colDefs[2].width - 4), curX + 2.5, y + 5.5);
      curX += colDefs[2].width;

      // Col 3: Father Name & Contact
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(7.2);
      doc.setTextColor(15, 23, 42);
      doc.text(truncatePdfText(doc, r.fatherName || '—', colDefs[3].width - 4), curX + 2.5, y + 4.2);
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(6.5);
      doc.setTextColor(100, 116, 139);
      doc.text(truncatePdfText(doc, r.fatherPhone ? `Ph: ${r.fatherPhone}` : 'No contact recorded', colDefs[3].width - 4), curX + 2.5, y + 8.0);
      curX += colDefs[3].width;

      // Col 4: Months Unpaid
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(7.0);
      const isChronic = r.unpaidMonthsCount >= 3;
      doc.setTextColor(isChronic ? 190 : 180, isChronic ? 18 : 83, isChronic ? 60 : 9);
      doc.text(`${r.unpaidMonthsCount} Month${r.unpaidMonthsCount !== 1 ? 's' : ''} Due`, curX + 2.5, y + 4.2);
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(6.0);
      doc.setTextColor(100, 116, 139);
      const notYet = r.notYetDueCount > 0 ? ` · +${r.notYetDueCount} not due` : '';
      const monthSub = r.oldestUnpaidMonth ? `Since ${formatMonthName(r.oldestUnpaidMonth)}${notYet}` : 'Not yet due';
      doc.text(truncatePdfText(doc, monthSub, colDefs[4].width - 4), curX + 2.5, y + 7.8);
      curX += colDefs[4].width;

      // Col 5: Arrears, with the fine since last payment underneath
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(7.5);
      doc.setTextColor(225, 29, 72); // rose-600
      doc.text(formatCurrency(r.totalOutstanding), curX + colDefs[5].width - 2.5, y + 4.6, { align: 'right' });
      if (r.fineSincePayment && r.fineSincePayment > 0) {
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(6.0);
        doc.setTextColor(100, 116, 139);
        doc.text(`Fine ${formatCurrency(r.fineSincePayment)}`, curX + colDefs[5].width - 2.5, y + 8.0, { align: 'right' });
      }

      y += rowH;
    });
  }

  // 7. Totals Footer
  if (y + 10 > pageHeight - 25) {
    doc.addPage('a4', 'portrait');
    drawRunningHeader();
    y = margin + 9.5;
    drawTableHeader(y);
    y += tableHeaderHeight;
  }

  const totalsH = 7.5;
  doc.setFillColor(241, 245, 249); // slate-100
  doc.rect(margin, y, contentWidth, totalsH, 'F');
  doc.setDrawColor(203, 213, 225);
  doc.setLineWidth(0.4);
  doc.line(margin, y, margin + contentWidth, y);
  doc.line(margin, y + totalsH, margin + contentWidth, y + totalsH);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.2);
  doc.setTextColor(15, 23, 42);
  doc.text(`TOTAL AUDITED DEFAULTERS: ${rows.length}`, margin + 4, y + 5.0);

  doc.text('TOTAL OUTSTANDING ARREARS:', margin + contentWidth - colDefs[5].width - 4, y + 5.0, { align: 'right' });
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.8);
  doc.setTextColor(225, 29, 72); // rose-600
  doc.text(formatCurrency(totalOut), margin + contentWidth - 2.5, y + 5.0, { align: 'right' });
  y += totalsH + 12;

  // 8. Official Signatures Block
  if (y + 22 > pageHeight - 16) {
    doc.addPage('a4', 'portrait');
    y = margin + 12;
  }

  const sigW = 48;
  const sigGap = (contentWidth - sigW * 3) / 2;

  // Signature 1: Recovery Officer
  const sig1X = margin;
  doc.setDrawColor(148, 163, 184);
  doc.setLineWidth(0.3);
  doc.line(sig1X, y + 6, sig1X + sigW, y + 6);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(6.5);
  doc.setTextColor(51, 65, 85);
  doc.text('Recovery Incharge / Cashier', sig1X + sigW / 2, y + 9.5, { align: 'center' });
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(5.8);
  doc.setTextColor(148, 163, 184);
  doc.text('Signature & Date', sig1X + sigW / 2, y + 13, { align: 'center' });

  // Signature 2: Accounts Officer
  const sig2X = sig1X + sigW + sigGap;
  doc.line(sig2X, y + 6, sig2X + sigW, y + 6);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(6.5);
  doc.setTextColor(51, 65, 85);
  doc.text('Accounts Officer / Auditor', sig2X + sigW / 2, y + 9.5, { align: 'center' });
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(5.8);
  doc.setTextColor(148, 163, 184);
  doc.text('Verification & Audit Stamp', sig2X + sigW / 2, y + 13, { align: 'center' });

  // Signature 3: Principal / Directive
  const sig3X = sig2X + sigW + sigGap;
  doc.line(sig3X, y + 6, sig3X + sigW, y + 6);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(6.5);
  doc.setTextColor(51, 65, 85);
  doc.text('Principal / Administrative Head', sig3X + sigW / 2, y + 9.5, { align: 'center' });
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(5.8);
  doc.setTextColor(148, 163, 184);
  doc.text('Recovery Directive & Approval', sig3X + sigW / 2, y + 13, { align: 'center' });

  // 9. Page x of y at the top right of every page (no footer)
  const pageCount = doc.getNumberOfPages();
  for (let i = 1; i <= pageCount; i++) {
    doc.setPage(i);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(6.8);
    doc.setTextColor(100, 116, 139);
    doc.text(`Page ${i} of ${pageCount}`, pageWidth - margin, 8, { align: 'right' });
  }

  return doc;
}

/**
 * Generate and download the Student Unpaid Fee Arrears Audit report as a PDF file
 */
export async function printOutstandingArrearsPdf(
  rows: OutstandingArrearsPdfRow[],
  context: PdfExportContext,
  monthLabel: string,
  asOfLabel?: string
) {
  if (context.institute.logoUrl && !context.institute.logoUrl.startsWith('data:image/')) {
    const loadedLogo = await preloadImageForPdf(context.institute.logoUrl);
    if (loadedLogo) {
      context = { ...context, institute: { ...context.institute, logoUrl: loadedLogo } };
    }
  }

  const doc = buildOutstandingArrearsDoc(rows, context, monthLabel, asOfLabel);
  doc.autoPrint();
  const blob = doc.output('blob');
  const blobUrl = URL.createObjectURL(blob);

  // Hidden print iframe
  const iframe = document.createElement('iframe');
  iframe.id = `pdf-arrears-print-iframe-${Date.now()}`;
  iframe.style.position = 'fixed';
  iframe.style.right = '0';
  iframe.style.bottom = '0';
  iframe.style.width = '0';
  iframe.style.height = '0';
  iframe.style.border = '0';
  iframe.style.opacity = '0';
  iframe.style.pointerEvents = 'none';
  iframe.src = blobUrl;
  document.body.appendChild(iframe);

  iframe.onload = () => {
    try {
      iframe.contentWindow?.focus();
      iframe.contentWindow?.print();
    } catch (e) {
      console.warn('Iframe printing was blocked, opening PDF in new window:', e);
      window.open(blobUrl, '_blank');
    }
  };

  // Revoke object URL after delay
  setTimeout(() => {
    try {
      if (document.body.contains(iframe)) {
        document.body.removeChild(iframe);
      }
      URL.revokeObjectURL(blobUrl);
    } catch {
      // ignore
    }
  }, 120000);
}

export async function exportOutstandingArrearsPdf(
  rows: OutstandingArrearsPdfRow[],
  context: PdfExportContext,
  monthLabel: string,
  filename?: string,
  asOfLabel?: string
) {
  if (context.institute.logoUrl && !context.institute.logoUrl.startsWith('data:image/')) {
    const loadedLogo = await preloadImageForPdf(context.institute.logoUrl);
    if (loadedLogo) {
      context = { ...context, institute: { ...context.institute, logoUrl: loadedLogo } };
    }
  }

  const doc = buildOutstandingArrearsDoc(rows, context, monthLabel, asOfLabel);
  const safeFilename = filename || `Student_Fee_Arrears_${monthLabel.replace(/\s+/g, '_')}.pdf`;
  doc.save(safeFilename);
}

export interface FeeCollectionReportPdfRow {
  date: string;
  regNo: string;
  studentName: string;
  className: string;
  feeMonth: string;
  /** Payment mode text. Present on collection reports (adds a MODE column); absent on unpaid-voucher lists. */
  paymentMode?: string;
  total: number;
  paid: number;
  /** On collection reports (paymentMode present) this is the voucher's balance after this payment. */
  balance: number;
}

export function buildFeeCollectionReportDoc(
  rows: FeeCollectionReportPdfRow[],
  context: PdfExportContext,
  reportTitle: string
): jsPDF {
  const doc = new jsPDF({
    orientation: 'landscape',
    unit: 'mm',
    format: 'a4',
  });

  const pageWidth = 297;
  const pageHeight = 210;
  const margin = 10;
  const contentWidth = pageWidth - margin * 2; // 277 mm
  let y = margin;

  // Primary brand theme colors
  const [brandR, brandG, brandB] = hexToRgb(context.themeColor || '#0f766e');
  const brandTintR = Math.round(255 - (255 - brandR) * 0.08);
  const brandTintG = Math.round(255 - (255 - brandG) * 0.08);
  const brandTintB = Math.round(255 - (255 - brandB) * 0.08);
  const brandBorderR = Math.round(255 - (255 - brandR) * 0.25);
  const brandBorderG = Math.round(255 - (255 - brandG) * 0.25);
  const brandBorderB = Math.round(255 - (255 - brandB) * 0.25);

  // 1. Institute Header & Logo / Monogram Fallback
  const logoUrl = context.institute.logoUrl;
  const hasLogo = Boolean(logoUrl && logoUrl.trim().length > 0);

  if (hasLogo) {
    try {
      const format =
        logoUrl.startsWith('data:image/jpeg') || logoUrl.startsWith('data:image/jpg') ? 'JPEG' : 'PNG';
      doc.addImage(logoUrl, format, margin, y, 14, 14);
    } catch (e) {
      console.warn('Could not render logo in Fee Collection Report PDF:', e);
      // Fallback crest
      doc.setFillColor(brandTintR, brandTintG, brandTintB);
      doc.setDrawColor(brandBorderR, brandBorderG, brandBorderB);
      doc.setLineWidth(0.35);
      doc.roundedRect(margin, y, 14, 14, 2, 2, 'FD');
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(10);
      doc.setTextColor(brandR, brandG, brandB);
      const initial = (context.institute.name || 'S').trim().charAt(0).toUpperCase();
      doc.text(initial, margin + 7, y + 9.2, { align: 'center' });
    }
  } else {
    // Institutional crest monogram
    doc.setFillColor(brandTintR, brandTintG, brandTintB);
    doc.setDrawColor(brandBorderR, brandBorderG, brandBorderB);
    doc.setLineWidth(0.35);
    doc.roundedRect(margin, y, 14, 14, 2, 2, 'FD');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10);
    doc.setTextColor(brandR, brandG, brandB);
    const initial = (context.institute.name || 'S').trim().charAt(0).toUpperCase();
    doc.text(initial, margin + 7, y + 9.2, { align: 'center' });
  }

  // Consistent left alignment regardless of logo presence
  const textStartX = margin + 17.5;

  // Institute Name
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(13.5);
  doc.setTextColor(15, 23, 42); // slate-900
  doc.text(
    truncatePdfText(doc, (context.institute.name || 'INSTITUTE NAME').toUpperCase(), contentWidth - 85),
    textStartX,
    y + 4.5
  );

  // Address & Institutional Details
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.2);
  doc.setTextColor(100, 116, 139); // slate-500
  const subDetails = [
    context.institute.address,
    context.institute.phone ? `Ph: ${context.institute.phone}` : '',
    context.institute.email ? `Email: ${context.institute.email}` : '',
    context.institute.regNo ? `Reg #: ${context.institute.regNo}` : '',
  ]
    .filter(Boolean)
    .join('   •   ');
  doc.text(truncatePdfText(doc, subDetails, contentWidth - 85), textStartX, y + 9.2);

  // Right Header: Official Classification Badge & Timestamp
  const badgeWidth = 56;
  const badgeHeight = 6.5;
  const badgeX = pageWidth - margin - badgeWidth;
  doc.setFillColor(brandTintR, brandTintG, brandTintB);
  doc.setDrawColor(brandBorderR, brandBorderG, brandBorderB);
  doc.setLineWidth(0.3);
  doc.roundedRect(badgeX, y, badgeWidth, badgeHeight, 1.5, 1.5, 'FD');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(6.8);
  doc.setTextColor(brandR, brandG, brandB);
  doc.text('OFFICIAL FINANCIAL AUDIT REPORT', badgeX + badgeWidth / 2, y + 4.3, { align: 'center' });

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(6.8);
  doc.setTextColor(100, 116, 139);
  const now = new Date();
  const dateStr = now.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
  const timeStr = now.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit', hour12: true });
  doc.text(`Generated: ${dateStr} at ${timeStr}`, pageWidth - margin, y + 11.5, { align: 'right' });

  y += 16;

  // Header bottom dividing line
  doc.setDrawColor(226, 232, 240); // slate-200
  doc.setLineWidth(0.35);
  doc.line(margin, y, margin + contentWidth, y);
  y += 3.5;

  // 2. Compute Totals for KPI banner
  const totals = rows.reduce(
    (acc, r) => ({
      total: acc.total + r.total,
      paid: acc.paid + r.paid,
      balance: acc.balance + r.balance,
    }),
    { total: 0, paid: 0, balance: 0 }
  );

  // 3. Document Title Banner
  const bannerHeight = 8.5;
  doc.setFillColor(248, 250, 252); // slate-50
  doc.setDrawColor(226, 232, 240); // slate-200
  doc.rect(margin, y, contentWidth, bannerHeight, 'FD');

  // Primary brand left decorative accent
  doc.setFillColor(brandR, brandG, brandB);
  doc.rect(margin, y, 2.5, bannerHeight, 'F');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9);
  doc.setTextColor(30, 41, 59); // slate-800
  doc.text(
    truncatePdfText(doc, reportTitle.toUpperCase(), contentWidth - 70),
    margin + 6,
    y + 5.5
  );

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.2);
  doc.setTextColor(71, 85, 105);
  doc.text(
    `${rows.length} RECORD${rows.length !== 1 ? 'S' : ''} AUDITED`,
    pageWidth - margin - 4,
    y + 5.5,
    { align: 'right' }
  );
  y += bannerHeight + 3;

  // 4. Executive Summary KPI Ribbon (4 compact metric boxes)
  const kpiBoxHeight = 10;
  const kpiGap = 3;
  const kpiBoxWidth = (contentWidth - kpiGap * 3) / 4; // ~67mm each

  // Box 1: Total Records
  doc.setFillColor(255, 255, 255);
  doc.setDrawColor(226, 232, 240);
  doc.rect(margin, y, kpiBoxWidth, kpiBoxHeight, 'FD');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(5.8);
  doc.setTextColor(100, 116, 139);
  doc.text('TOTAL TRANSACTIONS', margin + 3, y + 3.8);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5);
  doc.setTextColor(15, 23, 42);
  doc.text(`${rows.length} Entries`, margin + 3, y + 8);

  // Box 2: Total Billed Amount
  const box2X = margin + kpiBoxWidth + kpiGap;
  doc.setFillColor(255, 255, 255);
  doc.rect(box2X, y, kpiBoxWidth, kpiBoxHeight, 'FD');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(5.8);
  doc.setTextColor(100, 116, 139);
  doc.text('TOTAL BILLED AMOUNT', box2X + 3, y + 3.8);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5);
  doc.setTextColor(15, 23, 42);
  doc.text(formatCurrency(totals.total), box2X + 3, y + 8);

  // Box 3: Fee Collected (Paid)
  const box3X = box2X + kpiBoxWidth + kpiGap;
  doc.setFillColor(240, 253, 250); // teal-50
  doc.setDrawColor(153, 246, 228); // teal-200
  doc.rect(box3X, y, kpiBoxWidth, kpiBoxHeight, 'FD');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(5.8);
  doc.setTextColor(13, 148, 136); // teal-600
  const collectionRate = totals.total > 0 ? ` (${((totals.paid / totals.total) * 100).toFixed(0)}%)` : '';
  doc.text(`TOTAL COLLECTED${collectionRate}`, box3X + 3, y + 3.8);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5);
  doc.setTextColor(4, 120, 87); // emerald-700
  doc.text(formatCurrency(totals.paid), box3X + 3, y + 8);

  // Box 4: Outstanding Balance
  const box4X = box3X + kpiBoxWidth + kpiGap;
  const hasBalance = totals.balance > 0;
  doc.setFillColor(hasBalance ? 255 : 255, hasBalance ? 241 : 255, hasBalance ? 242 : 255); // rose-50 or white
  doc.setDrawColor(hasBalance ? 254 : 226, hasBalance ? 205 : 232, hasBalance ? 211 : 240); // rose-200 or slate-200
  doc.rect(box4X, y, kpiBoxWidth, kpiBoxHeight, 'FD');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(5.8);
  doc.setTextColor(hasBalance ? 190 : 100, hasBalance ? 18 : 116, hasBalance ? 60 : 139);
  doc.text('OUTSTANDING BALANCE', box4X + 3, y + 3.8);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5);
  doc.setTextColor(hasBalance ? 225 : 100, hasBalance ? 29 : 116, hasBalance ? 72 : 139); // rose-600
  doc.text(formatCurrency(totals.balance), box4X + 3, y + 8);

  y += kpiBoxHeight + 4;

  // 5. Table Configuration
  const hasMode = rows.some((r) => r.paymentMode !== undefined);
  // Widths always add up to the 277 mm of usable width.
  const colDefs = hasMode
    ? [
        { title: 'SR#', width: 12, align: 'center' as const },
        { title: 'DATE', width: 25, align: 'left' as const },
        { title: 'REG NO', width: 26, align: 'left' as const },
        { title: 'STUDENT NAME', width: 62, align: 'left' as const },
        { title: 'CLASS', width: 28, align: 'left' as const },
        { title: 'FEE MONTH', width: 32, align: 'left' as const },
        { title: 'MODE', width: 30, align: 'left' as const },
        { title: 'PAID', width: 30, align: 'right' as const },
        { title: 'BALANCE AFTER', width: 32, align: 'right' as const },
      ]
    : [
        { title: 'SR#', width: 12, align: 'center' as const },
        { title: 'DATE', width: 25, align: 'left' as const },
        { title: 'REG NO', width: 28, align: 'left' as const },
        { title: 'STUDENT NAME', width: 61, align: 'left' as const },
        { title: 'CLASS', width: 26, align: 'left' as const },
        { title: 'FEE MONTH', width: 32, align: 'left' as const },
        { title: 'TOTAL', width: 31, align: 'right' as const },
        { title: 'PAID', width: 31, align: 'right' as const },
        { title: 'BALANCE', width: 31, align: 'right' as const },
      ];
  const iMode = hasMode ? 6 : -1;
  // Collection reports (hasMode) have no TOTAL column: iTotal is -1 there.
  const iTotal = hasMode ? -1 : 6;
  const iPaid = hasMode ? 7 : 7;
  const iBal = hasMode ? 8 : 8;

  const tableHeaderHeight = 7.5;

  const drawTableHeader = (curY: number) => {
    doc.setFillColor(brandR, brandG, brandB);
    doc.rect(margin, curY, contentWidth, tableHeaderHeight, 'F');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(6.8);
    doc.setTextColor(255, 255, 255);
    let curX = margin;
    colDefs.forEach((col) => {
      if (col.align === 'right') {
        doc.text(col.title, curX + col.width - 2.5, curY + 4.9, { align: 'right' });
      } else if (col.align === 'center') {
        doc.text(col.title, curX + col.width / 2, curY + 4.9, { align: 'center' });
      } else {
        doc.text(col.title, curX + 2.5, curY + 4.9);
      }
      curX += col.width;
    });
  };

  const drawRunningHeader = () => {
    // Multi-page running institutional top header
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8);
    doc.setTextColor(30, 41, 59);
    const subTitle = truncatePdfText(
      doc,
      `${context.institute.name || 'INSTITUTE NAME'}   •   ${reportTitle.toUpperCase()} (Continued)`,
      contentWidth - 65
    );
    doc.text(subTitle, margin, margin + 4);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(6.8);
    doc.setTextColor(100, 116, 139);
    doc.text(`Generated: ${dateStr}`, pageWidth - margin, margin + 4, { align: 'right' });

    doc.setDrawColor(226, 232, 240);
    doc.setLineWidth(0.3);
    doc.line(margin, margin + 6.5, margin + contentWidth, margin + 6.5);
  };

  drawTableHeader(y);
  y += tableHeaderHeight;

  // 6. Data Rows
  const rowH = 6.8;

  if (rows.length === 0) {
    doc.setFillColor(255, 255, 255);
    doc.rect(margin, y, contentWidth, 12, 'F');
    doc.setFont('helvetica', 'italic');
    doc.setFontSize(8);
    doc.setTextColor(148, 163, 184);
    doc.text('No fee collection transactions found matching the selected criteria.', pageWidth / 2, y + 7.5, {
      align: 'center',
    });
    y += 12;
  } else {
    rows.forEach((r, idx) => {
      // Check page break
      if (y + rowH > pageHeight - 20) {
        doc.addPage('a4', 'landscape');
        drawRunningHeader();
        y = margin + 9.5;
        drawTableHeader(y);
        y += tableHeaderHeight;
      }

      const isEven = idx % 2 === 0;
      doc.setFillColor(isEven ? 255 : 248, isEven ? 255 : 250, isEven ? 255 : 252);
      doc.rect(margin, y, contentWidth, rowH, 'F');
      doc.setDrawColor(226, 232, 240);
      doc.setLineWidth(0.2);
      doc.line(margin, y + rowH, margin + contentWidth, y + rowH);

      let curX = margin;

      // Col 0: SR#
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(6.8);
      doc.setTextColor(100, 116, 139);
      doc.text(String(idx + 1), curX + colDefs[0].width / 2, y + 4.6, { align: 'center' });
      curX += colDefs[0].width;

      // Col 1: DATE
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(6.8);
      doc.setTextColor(51, 65, 85);
      doc.text(truncatePdfText(doc, r.date, colDefs[1].width - 4), curX + 2.5, y + 4.6);
      curX += colDefs[1].width;

      // Col 2: REG NO
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(6.8);
      doc.setTextColor(brandR, brandG, brandB);
      doc.text(truncatePdfText(doc, r.regNo || '—', colDefs[2].width - 4), curX + 2.5, y + 4.6);
      curX += colDefs[2].width;

      // Col 3: STUDENT NAME
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(7.2);
      doc.setTextColor(15, 23, 42);
      doc.text(truncatePdfText(doc, r.studentName, colDefs[3].width - 4), curX + 2.5, y + 4.6);
      curX += colDefs[3].width;

      // Col 4: CLASS
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(6.8);
      doc.setTextColor(71, 85, 105);
      doc.text(truncatePdfText(doc, r.className, colDefs[4].width - 4), curX + 2.5, y + 4.6);
      curX += colDefs[4].width;

      // Col 5: FEE MONTH
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(6.8);
      doc.setTextColor(71, 85, 105);
      doc.text(truncatePdfText(doc, r.feeMonth, colDefs[5].width - 4), curX + 2.5, y + 4.6);
      curX += colDefs[5].width;

      // MODE (collection reports only)
      if (hasMode) {
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(6.8);
        doc.setTextColor(71, 85, 105);
        doc.text(truncatePdfText(doc, r.paymentMode || '—', colDefs[iMode].width - 4), curX + 2.5, y + 4.6);
        curX += colDefs[iMode].width;
      }

      // TOTAL (unpaid-voucher lists only)
      if (!hasMode) {
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(7.2);
        doc.setTextColor(15, 23, 42);
        doc.text(formatCurrency(r.total), curX + colDefs[iTotal].width - 2.5, y + 4.6, { align: 'right' });
        curX += colDefs[iTotal].width;
      }

      // PAID
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(7.2);
      doc.setTextColor(4, 120, 87); // emerald-700
      doc.text(r.paid > 0 ? formatCurrency(r.paid) : '—', curX + colDefs[iPaid].width - 2.5, y + 4.6, { align: 'right' });
      curX += colDefs[iPaid].width;

      // BALANCE
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(7.2);
      if (r.balance > 0) {
        doc.setTextColor(225, 29, 72); // rose-600
        doc.text(formatCurrency(r.balance), curX + colDefs[iBal].width - 2.5, y + 4.6, { align: 'right' });
      } else {
        doc.setTextColor(148, 163, 184); // slate-400
        doc.text('—', curX + colDefs[iBal].width - 2.5, y + 4.6, { align: 'right' });
      }

      y += rowH;
    });
  }

  // 7. Grand Totals Table Row
  if (y + 10 > pageHeight - 25) {
    doc.addPage('a4', 'landscape');
    drawRunningHeader();
    y = margin + 9.5;
    drawTableHeader(y);
    y += tableHeaderHeight;
  }

  const totalsH = 7.5;
  doc.setFillColor(241, 245, 249); // slate-100
  doc.rect(margin, y, contentWidth, totalsH, 'F');
  doc.setDrawColor(203, 213, 225); // slate-300
  doc.setLineWidth(0.4);
  doc.line(margin, y, margin + contentWidth, y);
  doc.line(margin, y + totalsH, margin + contentWidth, y + totalsH);

  // Exact X positions for totals from colDefs. Collection reports total only the PAID column.
  const paidIdx = iPaid;
  const nonNumWidth = colDefs.slice(0, hasMode ? paidIdx : iTotal).reduce((sum, c) => sum + c.width, 0);
  const col6Right = hasMode ? 0 : margin + nonNumWidth + colDefs[iTotal].width - 2.5; // TOTAL col right edge
  const col7Right = hasMode
    ? margin + nonNumWidth + colDefs[paidIdx].width - 2.5
    : col6Right + colDefs[iPaid].width; // PAID col right edge
  const col8Right = col7Right + colDefs[iBal].width; // BALANCE col right edge

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.2);
  doc.setTextColor(15, 23, 42);
  doc.text(`GRAND TOTALS (${rows.length} Records):`, margin + nonNumWidth - 4, y + 5.0, { align: 'right' });

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.5);
  if (!hasMode) {
    // Total Billed
    doc.setTextColor(15, 23, 42);
    doc.text(formatCurrency(totals.total), col6Right, y + 5.0, { align: 'right' });
  }

  // Total Paid
  doc.setTextColor(4, 120, 87); // emerald-700
  doc.text(formatCurrency(totals.paid), col7Right, y + 5.0, { align: 'right' });

  if (!hasMode) {
    // Total Balance (no balance total on collection reports: balances after each payment are not additive)
    doc.setTextColor(totals.balance > 0 ? 225 : 100, totals.balance > 0 ? 29 : 116, totals.balance > 0 ? 72 : 139);
    doc.text(formatCurrency(totals.balance), col8Right, y + 5.0, { align: 'right' });
  }

  y += totalsH + 12;

  // 8. Official Signatures Block
  if (y + 22 > pageHeight - 16) {
    doc.addPage('a4', 'landscape');
    drawRunningHeader();
    y = margin + 18;
  }

  const sigW = 65;
  const sigGap = (contentWidth - sigW * 3) / 2;

  // Signature 1: Cashier / Prepared By
  const sig1X = margin;
  doc.setDrawColor(148, 163, 184);
  doc.setLineWidth(0.3);
  doc.line(sig1X, y + 6, sig1X + sigW, y + 6);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(6.8);
  doc.setTextColor(51, 65, 85);
  doc.text('Prepared By (Cashier / Accountant)', sig1X + sigW / 2, y + 10, { align: 'center' });
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(6);
  doc.setTextColor(148, 163, 184);
  doc.text('Date & Verification Signature', sig1X + sigW / 2, y + 13.5, { align: 'center' });

  // Signature 2: Verified By
  const sig2X = sig1X + sigW + sigGap;
  doc.line(sig2X, y + 6, sig2X + sigW, y + 6);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(6.8);
  doc.setTextColor(51, 65, 85);
  doc.text('Verified By (Accounts Incharge)', sig2X + sigW / 2, y + 10, { align: 'center' });
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(6);
  doc.setTextColor(148, 163, 184);
  doc.text('Audit Seal & Signature', sig2X + sigW / 2, y + 13.5, { align: 'center' });

  // Signature 3: Authorized / Stamp
  const sig3X = sig2X + sigW + sigGap;
  doc.line(sig3X, y + 6, sig3X + sigW, y + 6);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(6.8);
  doc.setTextColor(51, 65, 85);
  doc.text('Approved By (Principal / Director)', sig3X + sigW / 2, y + 10, { align: 'center' });
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(6);
  doc.setTextColor(148, 163, 184);
  doc.text('Official Stamp & Approval', sig3X + sigW / 2, y + 13.5, { align: 'center' });

  // 9. Running Footer & Dynamic Page Numbering on ALL pages
  const pageCount = doc.getNumberOfPages();
  for (let i = 1; i <= pageCount; i++) {
    doc.setPage(i);
    // Footer line
    doc.setDrawColor(226, 232, 240);
    doc.setLineWidth(0.3);
    doc.line(margin, pageHeight - 8, margin + contentWidth, pageHeight - 8);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(6.2);
    doc.setTextColor(148, 163, 184);
    doc.text(
      `${context.institute.name || 'School Fee System'}  •  Official Fee Collection Report`,
      margin,
      pageHeight - 4.5
    );

    doc.text(
      'System-generated financial document. Any alterations render this statement void.',
      pageWidth / 2,
      pageHeight - 4.5,
      { align: 'center' }
    );

    doc.setFont('helvetica', 'bold');
    doc.setTextColor(100, 116, 139);
    doc.text(`Page ${i} of ${pageCount}`, pageWidth - margin, pageHeight - 4.5, { align: 'right' });
  }

  return doc;
}

export async function printFeeCollectionReportPdf(
  rows: FeeCollectionReportPdfRow[],
  context: PdfExportContext,
  reportTitle: string
) {
  if (context.institute.logoUrl && !context.institute.logoUrl.startsWith('data:image/')) {
    const loadedLogo = await preloadImageForPdf(context.institute.logoUrl);
    if (loadedLogo) {
      context = { ...context, institute: { ...context.institute, logoUrl: loadedLogo } };
    }
  }

  const doc = buildFeeCollectionReportDoc(rows, context, reportTitle);
  doc.autoPrint();
  const blob = doc.output('blob');
  const blobUrl = URL.createObjectURL(blob);

  const iframe = document.createElement('iframe');
  iframe.id = `pdf-fee-report-print-iframe-${Date.now()}`;
  iframe.style.position = 'fixed';
  iframe.style.right = '0';
  iframe.style.bottom = '0';
  iframe.style.width = '0';
  iframe.style.height = '0';
  iframe.style.border = '0';
  iframe.style.opacity = '0';
  iframe.style.pointerEvents = 'none';
  iframe.src = blobUrl;
  document.body.appendChild(iframe);

  iframe.onload = () => {
    try {
      iframe.contentWindow?.focus();
      iframe.contentWindow?.print();
    } catch (e) {
      console.warn('Iframe printing was blocked, opening PDF in new window:', e);
      window.open(blobUrl, '_blank');
    }
  };

  setTimeout(() => {
    try {
      if (document.body.contains(iframe)) {
        document.body.removeChild(iframe);
      }
      URL.revokeObjectURL(blobUrl);
    } catch {
      // ignore
    }
  }, 120000);
}

export async function exportFeeCollectionReportPdf(
  rows: FeeCollectionReportPdfRow[],
  context: PdfExportContext,
  reportTitle: string,
  filename?: string
) {
  if (context.institute.logoUrl && !context.institute.logoUrl.startsWith('data:image/')) {
    const loadedLogo = await preloadImageForPdf(context.institute.logoUrl);
    if (loadedLogo) {
      context = { ...context, institute: { ...context.institute, logoUrl: loadedLogo } };
    }
  }

  const doc = buildFeeCollectionReportDoc(rows, context, reportTitle);
  const safeFilename = filename || `${reportTitle.replace(/[^a-zA-Z0-9_-]/g, '_')}.pdf`;
  doc.save(safeFilename);
}

/**
 * Render a single payment receipt slip onto an A4 jsPDF canvas (Dual or Single slip mode)
 */
function renderPaymentReceiptSlip(
  doc: jsPDF,
  receipt: PaymentReceiptData,
  context: PdfExportContext,
  copyTitle: string,
  startX: number,
  startY: number,
  width: number,
  height: number,
  isDualMode: boolean
) {
  const [themeR, themeG, themeB] = hexToRgb(context.themeColor || '#0f766e');
  const student = receipt.student;
  const voucher = receipt.voucher;
  const txn = receipt.transaction;
  const schoolClass = receipt.schoolClass || context.classes.find((c) => c.id === student?.classId || c.id === voucher?.classId);
  const activeBank = receipt.bankAccount || context.bankAccounts.find((b) => b.active && b.isDefault) || context.bankAccounts.find((b) => b.active);

  // Outer Slip Border
  doc.setDrawColor(203, 213, 225); // slate-300
  doc.setLineWidth(0.3);
  doc.setFillColor(255, 255, 255);
  doc.roundedRect(startX, startY, width, height, 2, 2, 'FD');

  let curY = startY + 3;

  // 1. Header: Logo + Institute Details + Receipt Badge
  const hasLogo = !!context.institute.logoUrl && context.institute.logoUrl.startsWith('data:image/');
  const logoSize = isDualMode ? 12 : 15;
  let headerTextX = startX + 4;

  if (hasLogo) {
    try {
      doc.addImage(context.institute.logoUrl, 'PNG', startX + 4, curY, logoSize, logoSize);
      headerTextX = startX + 4 + logoSize + 3;
    } catch {
      // fallback if image embedding fails
    }
  }

  // Institute Name
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(VOUCHER_FONT.title); // same as the voucher's institute name
  doc.setTextColor(15, 23, 42); // slate-900
  const instName = (context.institute.name || 'INSTITUTE NAME').toUpperCase();
  doc.text(instName, headerTextX, curY + (isDualMode ? 4 : 4.5));

  // Institute Address & Contact
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(isDualMode ? 6 : 7);
  doc.setTextColor(100, 116, 139); // slate-500
  const subLine = [
    context.institute.address,
    context.institute.phone ? `Ph: ${context.institute.phone}` : '',
    context.institute.regNo ? `Reg: ${context.institute.regNo}` : '',
  ]
    .filter(Boolean)
    .join(' • ');
  doc.text(truncatePdfText(doc, subLine, width - (headerTextX - startX) - 52), headerTextX, curY + (isDualMode ? 7.5 : 8.5));

  // Right Header Badge (Official Receipt + Copy Title)
  const badgeWidth = isDualMode ? 48 : 56;
  const badgeX = startX + width - badgeWidth - 4;
  doc.setFillColor(themeR, themeG, themeB);
  doc.roundedRect(badgeX, curY, badgeWidth, isDualMode ? 11 : 13, 1.5, 1.5, 'F');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(isDualMode ? 7.5 : 9);
  doc.setTextColor(255, 255, 255);
  doc.text('PAYMENT RECEIPT', badgeX + badgeWidth / 2, curY + (isDualMode ? 4.5 : 5.5), { align: 'center' });

  // Copy Pill Inside Header Badge
  doc.setFillColor(255, 255, 255);
  doc.roundedRect(badgeX + 2, curY + (isDualMode ? 6.2 : 7.2), badgeWidth - 4, isDualMode ? 3.8 : 4.8, 1, 1, 'F');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(isDualMode ? 5.5 : 6.5);
  doc.setTextColor(themeR, themeG, themeB);
  doc.text(copyTitle, badgeX + badgeWidth / 2, curY + (isDualMode ? 9 : 10.6), { align: 'center' });

  curY += isDualMode ? 13 : 16;

  // 2. Student & Transaction Metadata Ribbon (field text is the same size as the voucher's institute name)
  const metaPitch = 4.6;
  const metaHeight = metaPitch * 4 + 2;
  doc.setFillColor(248, 250, 252); // slate-50
  doc.setDrawColor(226, 232, 240); // slate-200
  doc.roundedRect(startX + 3, curY, width - 6, metaHeight, 1.5, 1.5, 'FD');

  const col1X = startX + 6;
  const col2X = startX + (width / 2) + 2;
  const colRight = (x: number) => x + (width / 2) - 8;

  const modeStr = `${paymentModeText(txn?.paymentMode)}${txn?.referenceNo ? ` [Ref: ${txn.referenceNo}]` : ''}`;
  const leftRows: [string, string][] = [
    ['Student Name:', student?.name || 'N/A'],
    ['Registration No:', student?.regNo || 'N/A'],
    ['Class:', schoolClass?.name || 'General'],
    ['Father Name:', student?.fatherName || 'N/A'],
  ];
  const rightRows: [string, string][] = [
    ['Payment Date:', txn?.date || new Date().toISOString().split('T')[0]],
    ['Payment Mode:', modeStr],
    ['Voucher #:', `${voucher?.voucherNo || 'N/A'} (${formatMonthName(voucher?.month || '')})`],
  ];
  const drawMetaColumn = (rows: [string, string][], x: number, rightLimit: number) => {
    doc.setFontSize(VOUCHER_FONT.title);
    doc.setFont('helvetica', 'normal');
    const labelW = Math.max(...rows.map(([l]) => doc.getTextWidth(l))) + 2;
    rows.forEach(([label, value], r) => {
      const y = curY + 4.3 + r * metaPitch;
      doc.setFont('helvetica', 'normal');
      doc.setTextColor(100, 116, 139);
      doc.text(label, x, y);
      doc.setFont('helvetica', 'bold');
      doc.setTextColor(15, 23, 42);
      doc.text(truncatePdfText(doc, value, rightLimit - x - labelW), x + labelW, y);
    });
  };
  drawMetaColumn(leftRows, col1X, col2X - 4);
  drawMetaColumn(rightRows, col2X, colRight(col2X) + 4);

  curY += metaHeight + (isDualMode ? 2.5 : 4);

  // 3. Fee Breakdown / Particulars Table (Lists ALL fee particulars, not just non-zero ones)
  const standardOrder: { kind: ParticularKind; defaultLabel: string }[] = [
    { kind: 'Tuition', defaultLabel: 'Tuition Fee' },
    { kind: 'Flex1', defaultLabel: 'Admission Fee' },
    { kind: 'Flex2', defaultLabel: 'Registration Fee' },
    { kind: 'Transport', defaultLabel: 'Transport Fee' },
    { kind: 'Fine', defaultLabel: 'Fine' },
    { kind: 'Flex3', defaultLabel: 'Exam Fee' },
    { kind: 'Flex4', defaultLabel: 'Other' },
    { kind: 'PreviousBalance', defaultLabel: 'Previous Balance' },
    { kind: 'Discount', defaultLabel: 'Discount in Fee' },
  ];

  const globalTemplates = (context.templates || [])
    .filter((t) => !t.studentId && !t.classId)
    .sort((a, b) => a.sortOrder - b.sortOrder);
  const classTemplates = (context.templates || []).filter(
    (t) => !t.studentId && t.classId === voucher?.classId && (!t.month || t.month === voucher?.month)
  );
  const studentTemplates = (context.templates || []).filter(
    (t) => t.studentId === student?.id && (!t.month || t.month === voucher?.month)
  );

  const sortMap = new Map<ParticularKind, number>();
  globalTemplates.forEach((t) => sortMap.set(t.kind, t.sortOrder));
  classTemplates.forEach((t) => {
    if (t.sortOrder !== undefined) sortMap.set(t.kind, t.sortOrder);
  });
  studentTemplates.forEach((t) => {
    if (t.sortOrder !== undefined) sortMap.set(t.kind, t.sortOrder);
  });

  const orderedKinds = standardOrder.slice().sort((a, b) => {
    const orderA = sortMap.get(a.kind) ?? 99;
    const orderB = sortMap.get(b.kind) ?? 99;
    return orderA - orderB;
  });

  const allParticularsToRender: VoucherItem[] = orderedKinds.map((ordered) => {
    const existing = (voucher?.particulars || []).find((p) => p.kind === ordered.kind);
    const studentOverride = studentTemplates.find((t) => t.kind === ordered.kind);
    const classOverride = classTemplates.find((t) => t.kind === ordered.kind);
    const globalTpl = globalTemplates.find((t) => t.kind === ordered.kind);
    let label =
      studentOverride?.label ||
      classOverride?.label ||
      globalTpl?.label ||
      (existing ? existing.label : ordered.defaultLabel);
    if (ordered.kind === 'Tuition') {
      label = label.replace(/\s*\(Class[^)]*\)/gi, '').trim() || 'Tuition Fee';
    } else if (ordered.kind === 'Transport') {
      label = studentOverride?.label || classOverride?.label || globalTpl?.label || 'Transport Fee';
    }
    return {
      kind: ordered.kind,
      label,
      amount: existing ? existing.amount : 0,
    };
  });

  const tableX = startX + 3;
  const tableW = width - 6;
  const colWDesc = tableW - 32;

  // Table Header (no background). Header, line items and net due use the voucher's type sizes.
  const hdrH = 5.5;
  doc.setDrawColor(203, 213, 225);
  doc.rect(tableX, curY, tableW, hdrH, 'D');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(VOUCHER_FONT.body);
  doc.setTextColor(0, 0, 0);
  doc.text('Particulars', tableX + 3, curY + 3.9);
  doc.text(`Amount (${getCurrencyCode()})`, tableX + tableW - 3, curY + 3.9, { align: 'right' });

  curY += hdrH;

  const rowHeight = 4.8;
  allParticularsToRender.forEach((p) => {
    doc.setDrawColor(230, 230, 230);
    doc.line(tableX, curY + rowHeight, tableX + tableW, curY + rowHeight);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(VOUCHER_FONT.body);
    doc.setTextColor(0, 0, 0);
    const amountStr = formatLineItemAmount(p.amount);
    doc.text(truncatePdfText(doc, p.label, colWDesc - 6 - doc.getTextWidth(amountStr)), tableX + 3, curY + rowHeight - 1.4);
    doc.text(amountStr, tableX + tableW - 3, curY + rowHeight - 1.4, { align: 'right' });

    curY += rowHeight;
  });

  // Net due line (shaded)
  const netH = 6.5;
  doc.setFillColor(248, 250, 252);
  doc.setDrawColor(203, 213, 225);
  doc.rect(tableX, curY, tableW, netH, 'FD');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(VOUCHER_FONT.title);
  doc.setTextColor(0, 0, 0);
  doc.text('NET DUE AMOUNT:', tableX + 3, curY + 4.6);
  doc.text(formatCurrency(voucher?.netDue || 0), tableX + tableW - 3, curY + 4.6, { align: 'right' });

  curY += netH + (isDualMode ? 2 : 3);

  // 4. Amount received box: amount on the right, remaining balance on the left
  const totalPaid = voucher?.amountPaid || txn?.amount || 0;
  const netDue = voucher?.netDue || 0;
  const remaining = Math.max(0, netDue - totalPaid);

  const payBoxH = isDualMode ? 10 : 13;
  doc.setFillColor(236, 253, 245); // emerald-50
  doc.setDrawColor(167, 243, 208); // emerald-200
  doc.roundedRect(startX + 3, curY, width - 6, payBoxH, 1.5, 1.5, 'FD');

  const payRight = startX + width - 6;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(isDualMode ? 5.5 : 6.5);
  doc.setTextColor(4, 120, 87); // emerald-700
  doc.text('AMOUNT RECEIVED', payRight, curY + (isDualMode ? 3.6 : 4.4), { align: 'right' });

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(isDualMode ? 9 : 11);
  doc.setTextColor(6, 95, 70); // emerald-800
  doc.text(formatCurrency(txn?.amount || 0), payRight, curY + (isDualMode ? 8 : 10.2), { align: 'right' });

  // Remaining balance on the left, laid out like the amount received: label on line 1, figure on line 2
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(isDualMode ? 5.5 : 6.5);
  doc.setTextColor(100, 116, 139);
  doc.text('REMAINING BALANCE', startX + 6, curY + (isDualMode ? 3.6 : 4.4));
  doc.setFontSize(isDualMode ? 9 : 11);
  doc.text(formatCurrency(remaining), startX + 6, curY + (isDualMode ? 8 : 10.2));

  curY += payBoxH + (isDualMode ? 2 : 3);

  // 6. Signatures & Stamp Lines
  const sigY = startY + height - (isDualMode ? 9.5 : 13);
  const sigW = isDualMode ? 38 : 50;

  // Depositor Signature
  doc.setDrawColor(148, 163, 184);
  doc.setLineWidth(0.3);
  doc.line(startX + 6, sigY, startX + 6 + sigW, sigY);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(isDualMode ? 5 : 6.5);
  doc.setTextColor(100, 116, 139);
  doc.text('Depositor / Parent Signature', startX + 6 + sigW / 2, sigY + 3, { align: 'center' });

  // Cashier / Officer Signature
  const rightSigX = startX + width - sigW - 6;
  doc.line(rightSigX, sigY, rightSigX + sigW, sigY);
  doc.text('Authorized Signatory / Stamp', rightSigX + sigW / 2, sigY + 3, { align: 'center' });
}

/**
 * Dedicated renderer for 80mm POS Thermal Receipt roll (crisp typography, compact layout, no overlaps)
 */
function renderThermalReceiptSlip(
  doc: jsPDF,
  receipt: PaymentReceiptData,
  context: PdfExportContext
) {
  const student = receipt.student;
  const voucher = receipt.voucher;
  const txn = receipt.transaction;
  const schoolClass = receipt.schoolClass || context.classes.find((c) => c.id === student?.classId || c.id === voucher?.classId);

  const totalPaid = voucher?.amountPaid || txn?.amount || 0;
  const netDue = voucher?.netDue || 0;
  const remaining = Math.max(0, netDue - totalPaid);
  const isFullyPaid = totalPaid >= netDue && netDue > 0;

  const width = 80;
  const leftX = 4;
  const rightX = 76;
  const contentW = 72;
  const centerX = width / 2;

  let curY = 5;

  // 1. Header
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10.5);
  doc.setTextColor(0, 0, 0);
  const instName = (context.institute.name || 'INSTITUTE NAME').toUpperCase();
  doc.text(truncatePdfText(doc, instName, contentW), centerX, curY, { align: 'center' });
  curY += 3.5;

  if (context.institute.address) {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(6.5);
    doc.setTextColor(60, 60, 60);
    doc.text(truncatePdfText(doc, context.institute.address, contentW), centerX, curY, { align: 'center' });
    curY += 3;
  }

  if (context.institute.phone) {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(6.5);
    doc.setTextColor(60, 60, 60);
    doc.text(`Ph: ${context.institute.phone}`, centerX, curY, { align: 'center' });
    curY += 3;
  }

  // Receipt Badge
  curY += 1;
  doc.setFillColor(0, 0, 0);
  doc.rect(leftX + 16, curY, contentW - 32, 4.5, 'F');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.5);
  doc.setTextColor(255, 255, 255);
  doc.text('PAYMENT RECEIPT', centerX, curY + 3.2, { align: 'center' });
  curY += 6.5;

  // Dashed separator
  doc.setDrawColor(150, 150, 150);
  doc.setLineWidth(0.2);
  doc.setLineDashPattern([1, 1], 0);
  doc.line(leftX, curY, rightX, curY);
  curY += 3;

  // 2. Transaction & Student Meta
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(6.8);
  doc.setTextColor(40, 40, 40);

  const drawThermalMetaRow = (label: string, value: string, isBoldVal = false) => {
    doc.setFont('helvetica', 'normal');
    doc.setTextColor(70, 70, 70);
    doc.text(label, leftX, curY);
    doc.setFont('helvetica', isBoldVal ? 'bold' : 'normal');
    doc.setTextColor(0, 0, 0);
    doc.text(truncatePdfText(doc, value, contentW - 22), rightX, curY, { align: 'right' });
    curY += 3.2;
  };

  drawThermalMetaRow('Date:', txn?.date || new Date().toISOString().split('T')[0]);
  drawThermalMetaRow('Student:', student?.name || 'N/A', true);
  drawThermalMetaRow('Reg / Roll #:', `${student?.regNo || 'N/A'}${student?.studentNo ? ` (${student.studentNo})` : ''}`);
  drawThermalMetaRow('Class:', schoolClass?.name || 'General');
  drawThermalMetaRow('Voucher #:', `${voucher?.voucherNo || 'N/A'} (${formatMonthName(voucher?.month || '')})`);
  drawThermalMetaRow('Mode:', `${paymentModeText(txn?.paymentMode)}${txn?.referenceNo ? ` [${txn.referenceNo}]` : ''}`);

  curY += 1;
  doc.line(leftX, curY, rightX, curY);
  curY += 3;

  // 3. Particulars Section (show non-zero particulars on compact roll)
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(6.5);
  doc.setTextColor(0, 0, 0);
  doc.text('PARTICULARS', leftX, curY);
  doc.text(`AMOUNT (${getCurrencyCode()})`, rightX, curY, { align: 'right' });
  curY += 2.5;

  doc.setLineDashPattern([], 0);
  doc.setDrawColor(200, 200, 200);
  doc.line(leftX, curY, rightX, curY);
  curY += 2.8;

  const particulars = (voucher?.particulars || []).filter((p) => p.amount !== 0);
  const thermalRows = particulars.length > 0 ? particulars : [{ label: 'Tuition Fee', amount: voucher?.netDue || 0, kind: 'Tuition' as ParticularKind }];

  thermalRows.forEach((p) => {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(6.5);
    doc.setTextColor(40, 40, 40);
    doc.text(truncatePdfText(doc, p.label, contentW - 25), leftX, curY);
    doc.setFont('courier', 'bold');
    doc.setTextColor(0, 0, 0);
    doc.text(formatCurrency(p.amount), rightX, curY, { align: 'right' });
    curY += 3.2;
  });

  // Net Due Line
  doc.setLineDashPattern([1, 1], 0);
  doc.setDrawColor(150, 150, 150);
  doc.line(leftX, curY, rightX, curY);
  curY += 3;

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7);
  doc.setTextColor(0, 0, 0);
  doc.text('Net Due:', leftX, curY);
  doc.setFont('courier', 'bold');
  doc.text(formatCurrency(voucher?.netDue || 0), rightX, curY, { align: 'right' });
  curY += 4;

  // 4. Amount Received Box
  doc.setLineDashPattern([], 0);
  doc.setFillColor(245, 245, 245);
  doc.setDrawColor(200, 200, 200);
  doc.rect(leftX, curY, contentW, 14, 'FD');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(6.5);
  doc.setTextColor(50, 50, 50);
  doc.text('PAID AMOUNT', centerX, curY + 3.2, { align: 'center' });

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.setTextColor(0, 0, 0);
  doc.text(formatCurrency(txn?.amount || 0), centerX, curY + 7.2, { align: 'center' });

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(6);
  doc.setTextColor(isFullyPaid ? 0 : 150, isFullyPaid ? 100 : 80, 0);
  doc.text(
    isFullyPaid ? '*** FULLY PAID ***' : `Remaining: ${formatCurrency(remaining)}`,
    centerX,
    curY + 11.5,
    { align: 'center' }
  );
  curY += 16;

  // 5. In Words & Notes
  doc.setFont('helvetica', 'italic');
  doc.setFontSize(5.5);
  doc.setTextColor(80, 80, 80);
  const wordsStr = `In Words: ${numberToWords(txn?.amount || 0)}`;
  doc.text(truncatePdfText(doc, wordsStr, contentW), centerX, curY, { align: 'center' });
  curY += 3.5;

  if (txn?.notes) {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(5.5);
    doc.setTextColor(80, 80, 80);
    doc.text(truncatePdfText(doc, `Notes: ${txn.notes}`, contentW), centerX, curY, { align: 'center' });
    curY += 3.5;
  }

  // 6. Signatures & Footer
  curY += 2;
  doc.setDrawColor(180, 180, 180);
  doc.line(leftX + 16, curY + 5, rightX - 16, curY + 5);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(5.5);
  doc.setTextColor(100, 100, 100);
  doc.text('Cashier Signature', centerX, curY + 8, { align: 'center' });

  curY += 11;
  doc.setFont('helvetica', 'italic');
  doc.setFontSize(5);
  doc.setTextColor(120, 120, 120);
  doc.text('Thank you for your payment!', centerX, curY, { align: 'center' });
}

/**
 * Builds the official Payment Receipt PDF Document supporting single or multiple receipts in dual slip (A4), single slip (A4), or thermal POS slip (80mm).
 */
export function buildPaymentReceiptPdf(
  receiptData: PaymentReceiptData | PaymentReceiptData[],
  context: PdfExportContext,
  options?: { copyMode?: 'dual' | 'single' | 'thermal' }
): jsPDF {
  const receipts = Array.isArray(receiptData) ? receiptData : [receiptData];
  const mode = options?.copyMode || 'dual';

  if (receipts.length === 0) {
    return new jsPDF();
  }

  if (mode === 'thermal') {
    // Thermal 80mm roll format
    const doc = new jsPDF({
      orientation: 'portrait',
      unit: 'mm',
      format: [80, 190],
    });
    receipts.forEach((r, idx) => {
      if (idx > 0) {
        doc.addPage([80, 190], 'portrait');
      }
      renderThermalReceiptSlip(doc, r, context);
    });
    return doc;
  }

  if (mode === 'single') {
    // Single full-page A4
    const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
    receipts.forEach((r, idx) => {
      if (idx > 0) {
        doc.addPage('a4', 'portrait');
      }
      renderPaymentReceiptSlip(doc, r, context, 'ORIGINAL RECEIPT', 10, 10, 190, 277, false);
    });
    return doc;
  }

  // Default: Dual Slip on A4 (Top: Student Copy, Bottom: Institute Copy)
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const slipW = 194;
  const slipH = 136;
  const leftX = 8;

  receipts.forEach((r, idx) => {
    if (idx > 0) {
      doc.addPage('a4', 'portrait');
    }

    // 1. Top Slip: Student Copy
    renderPaymentReceiptSlip(doc, r, context, 'STUDENT / PARENT COPY', leftX, 7, slipW, slipH, true);

    // 2. Perforated divider line between slips
    doc.setDrawColor(203, 213, 225);
    doc.setLineWidth(0.25);
    doc.setLineDashPattern([2, 2], 0);
    doc.line(leftX, 147, leftX + slipW, 147);
    doc.setLineDashPattern([], 0);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(6);
    doc.setTextColor(148, 163, 184);
    doc.text('✂ - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - -', leftX + 2, 148);

    // 3. Bottom Slip: Institute Copy
    renderPaymentReceiptSlip(doc, r, context, 'INSTITUTE / ACCOUNTS COPY', leftX, 153, slipW, slipH, true);
  });

  return doc;
}

/**
 * Export and download the official payment receipt as a PDF file
 */
export async function exportPaymentReceiptPdf(
  receiptData: PaymentReceiptData | PaymentReceiptData[],
  context: PdfExportContext,
  options?: { copyMode?: 'dual' | 'single' | 'thermal' },
  filename?: string
) {
  if (context.institute.logoUrl && !context.institute.logoUrl.startsWith('data:image/')) {
    const loadedLogo = await preloadImageForPdf(context.institute.logoUrl);
    if (loadedLogo) {
      context = { ...context, institute: { ...context.institute, logoUrl: loadedLogo } };
    }
  }

  const receipts = Array.isArray(receiptData) ? receiptData : [receiptData];
  const doc = buildPaymentReceiptPdf(receipts, context, options);

  let safeFilename = filename;
  if (!safeFilename) {
    if (receipts.length === 1) {
      const cleanTxnNo = (receipts[0].transaction?.txnNo || 'Receipt').replace(/[^a-zA-Z0-9_-]/g, '_');
      const cleanRegNo = (receipts[0].student?.regNo || '').replace(/[^a-zA-Z0-9_-]/g, '_');
      safeFilename = `Payment_Receipt_${cleanTxnNo}_${cleanRegNo}.pdf`;
    } else {
      safeFilename = `Batch_Payment_Receipts_${receipts.length}_Students.pdf`;
    }
  }
  doc.save(safeFilename);
}

/**
 * Print the official payment receipt directly via clean PDF iframe stream
 */
export async function printPaymentReceiptPdf(
  receiptData: PaymentReceiptData | PaymentReceiptData[],
  context: PdfExportContext,
  options?: { copyMode?: 'dual' | 'single' | 'thermal' }
) {
  if (context.institute.logoUrl && !context.institute.logoUrl.startsWith('data:image/')) {
    const loadedLogo = await preloadImageForPdf(context.institute.logoUrl);
    if (loadedLogo) {
      context = { ...context, institute: { ...context.institute, logoUrl: loadedLogo } };
    }
  }

  const receipts = Array.isArray(receiptData) ? receiptData : [receiptData];
  const doc = buildPaymentReceiptPdf(receipts, context, options);
  doc.autoPrint();
  const blob = doc.output('blob');
  const blobUrl = URL.createObjectURL(blob);

  const iframe = document.createElement('iframe');
  iframe.id = `pdf-receipt-print-iframe-${Date.now()}`;
  iframe.style.position = 'fixed';
  iframe.style.right = '0';
  iframe.style.bottom = '0';
  iframe.style.width = '0';
  iframe.style.height = '0';
  iframe.style.border = '0';
  iframe.style.opacity = '0';
  iframe.style.pointerEvents = 'none';
  iframe.src = blobUrl;
  document.body.appendChild(iframe);

  iframe.onload = () => {
    try {
      iframe.contentWindow?.focus();
      iframe.contentWindow?.print();
    } catch (e) {
      console.warn('Iframe printing was blocked, opening PDF in new window:', e);
      window.open(blobUrl, '_blank');
    }
  };

  setTimeout(() => {
    try {
      if (document.body.contains(iframe)) {
        document.body.removeChild(iframe);
      }
      URL.revokeObjectURL(blobUrl);
    } catch {
      // ignore
    }
  }, 120000);
}





export interface WriteOffRegisterPdfRow {
  writeOffNo: string;
  date: string;
  regNo: string;
  studentName: string;
  amount: number;
  reason: string;
  by: string;
  status: string; // 'In force' | 'Reversed'
  reversal: string; // reversal date / by / reason, or ''
}

/** Simple landscape register of write-offs (one row per write-off, wrapped text, page breaks). */
export function buildWriteOffRegisterDoc(
  rows: WriteOffRegisterPdfRow[],
  context: PdfExportContext,
  subtitle: string
): jsPDF {
  const doc = new jsPDF({ orientation: 'landscape', unit: 'pt', format: 'a4' });
  const W = doc.internal.pageSize.getWidth();
  const H = doc.internal.pageSize.getHeight();
  const M = 28;
  const cols = [
    { h: 'Write-off #', w: 70, k: 'writeOffNo' },
    { h: 'Date', w: 60, k: 'date' },
    { h: 'Reg #', w: 70, k: 'regNo' },
    { h: 'Student', w: 110, k: 'studentName' },
    { h: 'Amount', w: 62, k: 'amount', right: true },
    { h: 'Reason', w: 200, k: 'reason' },
    { h: 'Written off by', w: 80, k: 'by' },
    { h: 'Status', w: 50, k: 'status' },
    { h: 'Reversal', w: 100, k: 'reversal' },
  ] as const;
  const scale = (W - 2 * M) / cols.reduce((a, c) => a + c.w, 0);
  const widths = cols.map((c) => c.w * scale);
  let y = M;
  const header = () => {
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(13);
    doc.text(context.institute.name || '', M, y + 10);
    doc.setFontSize(10);
    doc.text('Fee Write-off Register', M, y + 26);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.text(subtitle, M, y + 38);
    y += 50;
    doc.setFillColor(230, 233, 238);
    doc.rect(M, y, W - 2 * M, 16, 'F');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8);
    let x = M;
    cols.forEach((c, i) => {
      const tx = (c as any).right ? x + widths[i] - 4 : x + 4;
      doc.text(c.h, tx, y + 11, { align: (c as any).right ? 'right' : 'left' });
      x += widths[i];
    });
    y += 16;
    doc.setFont('helvetica', 'normal');
  };
  header();
  let total = 0;
  rows.forEach((r) => {
    const cells = cols.map((c, i) => {
      const raw = c.k === 'amount' ? formatCurrency(r.amount) : String((r as any)[c.k] ?? '');
      return doc.splitTextToSize(raw, widths[i] - 8) as string[];
    });
    const lines = Math.max(...cells.map((c) => c.length));
    const rh = lines * 10 + 6;
    if (y + rh > H - M - 20) {
      doc.addPage();
      y = M;
      header();
    }
    if (r.status === 'In force') total += r.amount;
    doc.setFontSize(8);
    if (r.status === 'Reversed') doc.setTextColor(140, 140, 140);
    let x = M;
    cells.forEach((lns, i) => {
      const right = (cols[i] as any).right;
      doc.text(lns, right ? x + widths[i] - 4 : x + 4, y + 10, { align: right ? 'right' : 'left' });
      x += widths[i];
    });
    doc.setTextColor(0, 0, 0);
    doc.setDrawColor(215, 218, 224);
    doc.line(M, y + rh, W - M, y + rh);
    y += rh;
  });
  if (y + 24 > H - M) {
    doc.addPage();
    y = M;
  }
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9);
  doc.text(`Total written off (excluding reversed): ${formatCurrency(total)}`, M, y + 16);
  return doc;
}

export async function exportWriteOffRegisterPdf(
  rows: WriteOffRegisterPdfRow[],
  context: PdfExportContext,
  subtitle: string,
  filename: string
) {
  const doc = buildWriteOffRegisterDoc(rows, context, subtitle);
  doc.save(filename);
}

export async function printWriteOffRegisterPdf(rows: WriteOffRegisterPdfRow[], context: PdfExportContext, subtitle: string) {
  const doc = buildWriteOffRegisterDoc(rows, context, subtitle);
  doc.autoPrint();
  window.open(URL.createObjectURL(doc.output('blob')), '_blank');
}

export interface AttendanceRegisterPdf {
  title: string;
  subtitle: string;
  days: string[]; // YYYY-MM-DD columns
  /** Closed days: date -> 'H' (holiday) or 'W' (weekly off). */
  closed?: Record<string, string>;
  rows: { regNo: string; name: string; cells: Record<string, string>; present: number; late: number; absent: number; leave: number; percent: string }[];
}

/** Monthly attendance register (student x day grid), landscape A4, page breaks with repeated header. */
export function buildAttendanceRegisterDoc(data: AttendanceRegisterPdf, context: PdfExportContext): jsPDF {
  const doc = new jsPDF({ orientation: 'landscape', unit: 'pt', format: 'a4' });
  const W = doc.internal.pageSize.getWidth();
  const H = doc.internal.pageSize.getHeight();
  const M = 24;
  const fixedW = { reg: 52, name: 108, tot: 20, pct: 34 };
  const dayW = Math.min(16, (W - 2 * M - fixedW.reg - fixedW.name - fixedW.tot * 4 - fixedW.pct) / Math.max(1, data.days.length));
  const letter = (st?: string) => (st === 'Present' ? 'P' : st === 'Absent' ? 'A' : st === 'Late' ? 'L' : st === 'Leave' ? 'V' : '');
  const wide = data.days.length > 40;
  let y = M;
  const header = () => {
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(13);
    doc.text(context.institute.name || '', M, y + 10);
    doc.setFontSize(10);
    doc.text(data.title, M, y + 25);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.text(data.subtitle, M, y + 36);
    y += 46;
    doc.setFillColor(230, 233, 238);
    doc.rect(M, y, W - 2 * M, 16, 'F');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7);
    let x = M;
    doc.text('Reg #', x + 2, y + 11);
    x += fixedW.reg;
    doc.text('Student', x + 2, y + 11);
    x += fixedW.name;
    doc.setFontSize(wide ? 5 : 7);
    data.days.forEach((d) => {
      if (data.closed?.[d]) {
        doc.setFillColor(205, 208, 214);
        doc.rect(x, y, dayW, 16, 'F');
      }
      doc.text(String(Number(d.slice(8))), x + dayW / 2, y + 11, { align: 'center' });
      x += dayW;
    });
    doc.setFontSize(7);
    ['P', 'L', 'A', 'V'].forEach((h) => {
      doc.text(h, x + fixedW.tot / 2, y + 11, { align: 'center' });
      x += fixedW.tot;
    });
    doc.text('%', x + fixedW.pct / 2, y + 11, { align: 'center' });
    y += 16;
    doc.setFont('helvetica', 'normal');
  };
  header();
  const rh = 13;
  data.rows.forEach((r) => {
    if (y + rh > H - M - 24) {
      doc.addPage();
      y = M;
      header();
    }
    doc.setFontSize(7);
    let x = M;
    doc.text(String(r.regNo || ''), x + 2, y + 9);
    x += fixedW.reg;
    doc.text(doc.splitTextToSize(r.name || '', fixedW.name - 4)[0] || '', x + 2, y + 9);
    x += fixedW.name;
    data.days.forEach((d) => {
      if (data.closed?.[d]) {
        doc.setFillColor(238, 239, 242);
        doc.rect(x, y, dayW, rh, 'F');
        doc.setTextColor(120, 120, 120);
        doc.text(data.closed[d], x + dayW / 2, y + 9, { align: 'center' });
        x += dayW;
        return;
      }
      const st = r.cells[d];
      if (st === 'Absent') doc.setTextColor(200, 30, 30);
      else if (st === 'Late') doc.setTextColor(190, 120, 0);
      else doc.setTextColor(0, 0, 0);
      doc.text(letter(st), x + dayW / 2, y + 9, { align: 'center' });
      x += dayW;
    });
    doc.setTextColor(0, 0, 0);
    [r.present, r.late, r.absent, r.leave].forEach((n) => {
      doc.text(String(n), x + fixedW.tot / 2, y + 9, { align: 'center' });
      x += fixedW.tot;
    });
    doc.text(r.percent, x + fixedW.pct / 2, y + 9, { align: 'center' });
    doc.setDrawColor(215, 218, 224);
    doc.line(M, y + rh, W - M, y + rh);
    y += rh;
  });
  // Signature spots: kept together on the last page, below the register.
  if (y + 70 > H - M - 14) {
    doc.addPage();
    y = M;
  }
  const sigY = Math.max(y + 46, H - M - 40);
  const sigW = (W - 2 * M - 2 * 60) / 3;
  ['Class Teacher', 'Section Head', 'Principal'].forEach((role, i) => {
    const x = M + i * (sigW + 60);
    doc.setDrawColor(60, 60, 60);
    doc.line(x, sigY, x + sigW, sigY);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8);
    doc.setTextColor(40, 40, 40);
    doc.text(role, x + sigW / 2, sigY + 11, { align: 'center' });
  });
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7);
  doc.setTextColor(90, 90, 90);
  doc.text('P = Present, L = Late, A = Absent, V = Leave, H = Holiday, W = Weekly off. Percentage = (Present + Late) / (Present + Late + Absent); Leave, holidays and days not taken are not counted.', M, H - M);
  return doc;
}

export async function exportAttendanceRegisterPdf(data: AttendanceRegisterPdf, context: PdfExportContext, filename: string) {
  buildAttendanceRegisterDoc(data, context).save(filename);
}

export interface AttendanceStatementPdf {
  student: { name: string; regNo: string; fatherName?: string; className: string };
  from: string;
  to: string;
  /** First day that counts for this student, when later than `from`. */
  countedFrom?: string;
  totals: { present: number; late: number; absent: number; leave: number; percent: number | null };
  months: { month: string; present: number; late: number; absent: number; leave: number; percent: number | null }[];
  exceptions: { date: string; status: string; remark: string }[];
}

const pctText = (p: number | null | undefined) => (p == null ? '-' : `${p}%`);
const WEEKDAY_SHORT = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

/** One-student attendance statement (for parents): totals, month by month, and every absence, late and leave. */
export function buildAttendanceStatementDoc(data: AttendanceStatementPdf, context: PdfExportContext): jsPDF {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'pt', format: 'a4' });
  const W = doc.internal.pageSize.getWidth();
  const H = doc.internal.pageSize.getHeight();
  const M = 40;
  let y = M;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(15);
  doc.text(context.institute.name || '', M, y + 12);
  doc.setFontSize(11);
  doc.text('Student Attendance Statement', M, y + 30);
  y += 48;
  doc.setFontSize(9);
  const info: [string, string][] = [
    ['Student', data.student.name],
    ['Reg #', data.student.regNo || ''],
    ["Father's name", data.student.fatherName || ''],
    ['Class', data.student.className || ''],
    ['Period', `${data.from} to ${data.to}`],
    ...(data.countedFrom && data.countedFrom > data.from ? [['Counted from', `${data.countedFrom} (attendance start)`] as [string, string]] : []),
  ];
  info.forEach(([k, v]) => {
    doc.setFont('helvetica', 'bold');
    doc.text(`${k}:`, M, y);
    doc.setFont('helvetica', 'normal');
    doc.text(v, M + 80, y);
    y += 14;
  });
  y += 6;
  // Totals boxes
  const boxes: [string, string][] = [
    ['Present', String(data.totals.present)],
    ['Late', String(data.totals.late)],
    ['Absent', String(data.totals.absent)],
    ['Leave', String(data.totals.leave)],
    ['Attendance', pctText(data.totals.percent)],
  ];
  const bw = (W - 2 * M - 4 * 8) / 5;
  boxes.forEach(([k, v], i) => {
    const x = M + i * (bw + 8);
    doc.setDrawColor(200, 204, 210);
    doc.setFillColor(246, 247, 249);
    doc.rect(x, y, bw, 40, 'FD');
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.text(k, x + bw / 2, y + 14, { align: 'center' });
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(14);
    doc.text(v, x + bw / 2, y + 32, { align: 'center' });
  });
  y += 58;

  const table = (title: string, cols: { h: string; w: number; right?: boolean }[], rows: string[][]) => {
    const scale = (W - 2 * M) / cols.reduce((a, c) => a + c.w, 0);
    const widths = cols.map((c) => c.w * scale);
    const head = () => {
      doc.setFillColor(230, 233, 238);
      doc.rect(M, y, W - 2 * M, 16, 'F');
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(8);
      let x = M;
      cols.forEach((c, i) => {
        doc.text(c.h, c.right ? x + widths[i] - 4 : x + 4, y + 11, { align: c.right ? 'right' : 'left' });
        x += widths[i];
      });
      y += 16;
    };
    if (y + 60 > H - M) { doc.addPage(); y = M; }
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10);
    doc.text(title, M, y + 4);
    y += 12;
    head();
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    if (!rows.length) {
      doc.text('None in this period.', M + 4, y + 11);
      y += 20;
      return;
    }
    rows.forEach((r) => {
      const cells = r.map((t, i) => doc.splitTextToSize(t, widths[i] - 8) as string[]);
      const rh = Math.max(...cells.map((c) => c.length)) * 10 + 5;
      if (y + rh > H - M - 16) { doc.addPage(); y = M; head(); doc.setFont('helvetica', 'normal'); doc.setFontSize(8); }
      let x = M;
      cells.forEach((lns, i) => {
        doc.text(lns, cols[i].right ? x + widths[i] - 4 : x + 4, y + 10, { align: cols[i].right ? 'right' : 'left' });
        x += widths[i];
      });
      doc.setDrawColor(215, 218, 224);
      doc.line(M, y + rh, W - M, y + rh);
      y += rh;
    });
    y += 14;
  };
  table(
    'Month by month',
    [{ h: 'Month', w: 80 }, { h: 'Present', w: 60, right: true }, { h: 'Late', w: 60, right: true }, { h: 'Absent', w: 60, right: true }, { h: 'Leave', w: 60, right: true }, { h: 'Attendance', w: 80, right: true }],
    data.months.map((m) => [m.month, String(m.present), String(m.late), String(m.absent), String(m.leave), pctText(m.percent)])
  );
  table(
    'Absences, late arrivals and leave',
    [{ h: 'Date', w: 80 }, { h: 'Day', w: 50 }, { h: 'Status', w: 70 }, { h: 'Remark', w: 300 }],
    data.exceptions.map((e) => [e.date, WEEKDAY_SHORT[new Date(`${e.date}T00:00:00Z`).getUTCDay()], e.status, e.remark])
  );
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7);
  doc.setTextColor(100, 100, 100);
  doc.text('Attendance = (Present + Late) / (Present + Late + Absent). Leave, holidays, weekly off days and days not taken are not counted.', M, H - M + 8);
  return doc;
}

export async function exportAttendanceStatementPdf(data: AttendanceStatementPdf, context: PdfExportContext, filename: string) {
  buildAttendanceStatementDoc(data, context).save(filename);
}

export interface DailyAttendancePdf {
  date: string;
  closedNote?: string;
  rows: { className: string; students: number; taken: boolean; present: number; late: number; absent: number; leave: number }[];
}

/** One-page principal's report: attendance totals by class for a single day. */
export function buildDailyAttendanceReportDoc(data: DailyAttendancePdf, context: PdfExportContext): jsPDF {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'pt', format: 'a4' });
  const W = doc.internal.pageSize.getWidth();
  const H = doc.internal.pageSize.getHeight();
  const M = 40;
  let y = M;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(15);
  doc.text(context.institute.name || '', M, y + 12);
  doc.setFontSize(11);
  doc.text('Daily Attendance Report', M, y + 30);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  const wd = WEEKDAY_SHORT[new Date(`${data.date}T00:00:00Z`).getUTCDay()];
  doc.text(`Date: ${data.date} (${wd})${data.closedNote ? `   |   ${data.closedNote}` : ''}`, M, y + 46);
  y += 62;
  const cols = [
    { h: 'Class', w: 130 }, { h: 'Students', w: 55, r: true }, { h: 'Status', w: 65 },
    { h: 'Present', w: 55, r: true }, { h: 'Late', w: 45, r: true }, { h: 'Absent', w: 55, r: true }, { h: 'Leave', w: 45, r: true }, { h: 'Attendance', w: 65, r: true },
  ];
  const scale = (W - 2 * M) / cols.reduce((a, c) => a + c.w, 0);
  const widths = cols.map((c) => c.w * scale);
  const head = () => {
    doc.setFillColor(230, 233, 238);
    doc.rect(M, y, W - 2 * M, 18, 'F');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8);
    let x = M;
    cols.forEach((c, i) => { doc.text(c.h, c.r ? x + widths[i] - 4 : x + 4, y + 12, { align: c.r ? 'right' : 'left' }); x += widths[i]; });
    y += 18;
  };
  head();
  const line = (cells: string[], bold = false) => {
    if (y + 18 > H - M) { doc.addPage(); y = M; head(); }
    doc.setFont('helvetica', bold ? 'bold' : 'normal');
    doc.setFontSize(8.5);
    let x = M;
    cells.forEach((t, i) => { doc.text(t, cols[i].r ? x + widths[i] - 4 : x + 4, y + 12, { align: cols[i].r ? 'right' : 'left' }); x += widths[i]; });
    doc.setDrawColor(215, 218, 224);
    doc.line(M, y + 17, W - M, y + 17);
    y += 17;
  };
  const tot = { students: 0, present: 0, late: 0, absent: 0, leave: 0 };
  data.rows.forEach((r) => {
    const status = data.closedNote ? 'Closed' : r.taken ? 'Taken' : 'Not taken';
    tot.students += r.students;
    if (r.taken) { tot.present += r.present; tot.late += r.late; tot.absent += r.absent; tot.leave += r.leave; }
    const base = r.present + r.late + r.absent;
    line([r.className, String(r.students), status, r.taken ? String(r.present) : '-', r.taken ? String(r.late) : '-', r.taken ? String(r.absent) : '-', r.taken ? String(r.leave) : '-', r.taken && base ? `${Math.round(((r.present + r.late) / base) * 1000) / 10}%` : '-']);
  });
  const tb = tot.present + tot.late + tot.absent;
  line(['Total', String(tot.students), '', String(tot.present), String(tot.late), String(tot.absent), String(tot.leave), tb ? `${Math.round(((tot.present + tot.late) / tb) * 1000) / 10}%` : '-'], true);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7);
  doc.setTextColor(100, 100, 100);
  doc.text('Totals include only classes whose attendance was taken. Attendance = (Present + Late) / (Present + Late + Absent); Leave is not counted.', M, y + 20);
  return doc;
}

export async function exportDailyAttendanceReportPdf(data: DailyAttendancePdf, context: PdfExportContext, filename: string) {
  buildDailyAttendanceReportDoc(data, context).save(filename);
}
