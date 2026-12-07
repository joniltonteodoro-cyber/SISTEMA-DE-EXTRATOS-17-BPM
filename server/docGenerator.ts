import fs from 'node:fs';
import path from 'node:path';
import PDFDocument from 'pdfkit';
import {
  AlignmentType,
  BorderStyle,
  Document,
  Footer,
  Header,
  ImageRun,
  Packer,
  PageBorderDisplay,
  PageBorderOffsetFrom,
  PageBorderZOrder,
  PageNumber,
  Paragraph,
  TabStopPosition,
  TabStopType,
  Table,
  TableCell,
  TableRow,
  TextRun,
  UnderlineType,
  WidthType,
} from 'docx';
import { TextWatermark } from 'docx/watermarks';
import { splitClosingTextRuns } from '../src/lib/closingText.ts';
import {
  ALTERATION_CATEGORIES,
  MONTH_NAMES_PT,
  type AlterationCategoryId,
  type AlterationRecord,
  type Militar,
  type SystemSettings,
} from '../src/types/pmmt.ts';

export interface ExtractGenerationInput {
  extractId: string;
  militar: Militar;
  records: AlterationRecord[];
  settings: SystemSettings;
  locationDate: string;
  commanderName: string;
  commanderRank: string;
  commanderRgPm: string;
  commanderTitle: string;
  drafterName: string;
  drafterRank: string;
  drafterRgPm: string;
  drafterTitle: string;
  closingText: string;
  outputDir: string;
}

export interface ExtractGenerationResult {
  mode: 'sem_alteracoes' | 'com_alteracoes';
  pdfPath: string;
  docxPath: string;
}

const CREST_PMMT_PATH = path.resolve(process.cwd(), 'public', 'assets', 'crests', 'brasao_pmmt.jpg');
const CREST_MT_PATH = path.resolve(process.cwd(), 'public', 'assets', 'crests', 'brasao_mt.jpg');

function loadCrestBuffer(filePath: string): Buffer | null {
  try {
    if (fs.existsSync(filePath)) {
      return fs.readFileSync(filePath);
    }
  } catch {
    // ignore missing optional crest
  }
  return null;
}

function groupRecordsByCategory(records: AlterationRecord[]) {
  const map = new Map<AlterationCategoryId, AlterationRecord[]>();
  for (const cat of ALTERATION_CATEGORIES) {
    map.set(cat.id, []);
  }
  const sorted = [...records].sort((a, b) => {
    if (a.year !== b.year) return a.year - b.year;
    if (a.month !== b.month) return a.month - b.month;
    return a.publicationDate.localeCompare(b.publicationDate);
  });
  for (const rec of sorted) {
    const list = map.get(rec.category) || [];
    list.push(rec);
    map.set(rec.category, list);
  }
  return map;
}

function formatBehaviorSentence(behavior: string): string {
  const clean = (behavior || '').trim();
  if (!clean) return 'Não informado.';
  if (/^encontra-se/i.test(clean)) return clean;
  return `Encontra-se no Comportamento “${clean.toUpperCase()}”.`;
}

function splitNameAndSurNameStyle(fullName: string): string {
  const parts = (fullName || '').trim().split(/\s+/);
  if (parts.length <= 1) return fullName;
  const last = parts[parts.length - 1].toUpperCase();
  const rest = parts.slice(0, -1).join(' ');
  return `${rest} ${last}`;
}

function normalizeParagraphs(raw: string): string[] {
  const unified = String(raw || '')
    .replace(/\r\n?/g, '\n')
    .trim();
  if (!unified) return [];
  return unified
    .split(/\n\s*\n+/)
    .map((p) => p.replace(/\s+/g, ' ').trim())
    .filter(Boolean);
}

function formatRecordPrefixAndBody(rec: AlterationRecord): { prefix: string; bodyParagraphs: string[] } {
  const normalizedParagraphs = normalizeParagraphs(rec.fullText || '');
  const joinedText = normalizedParagraphs.join('\n\n');
  const monthUpper = (MONTH_NAMES_PT[rec.month - 1] || `MÊS ${rec.month}`).toUpperCase();

  if (normalizedParagraphs.length > 0) {
    const firstPara = normalizedParagraphs[0];
    const monthColonMatch = firstPara.match(
      /^(JANEIRO|FEVEREIRO|MAR[ÇC]O|ABRIL|MAIO|JUNHO|JULHO|AGOSTO|SETEMBRO|OUTUBRO|NOVEMBRO|DEZEMBRO)\s*\/\s*\d{4}\s*:\s*/i
    );
    if (monthColonMatch) {
      const prefix = `${monthColonMatch[0].trimEnd()} `;
      const firstBody = firstPara.slice(monthColonMatch[0].length).trimStart();
      return {
        prefix,
        bodyParagraphs: [firstBody, ...normalizedParagraphs.slice(1)].filter((p, idx) => idx === 0 || Boolean(p)),
      };
    }

    const peloMesmoMatch = firstPara.match(/^PELO\s+MESMO\b\s*:?\s*/i);
    if (peloMesmoMatch) {
      const firstBody = firstPara.slice(peloMesmoMatch[0].length).trimStart();
      return {
        prefix: 'PELO MESMO ',
        bodyParagraphs: [firstBody, ...normalizedParagraphs.slice(1)].filter((p, idx) => idx === 0 || Boolean(p)),
      };
    }
  }

  const headParts: string[] = [];
  if (rec.bulletinNumber && !joinedText.slice(0, 120).includes(rec.bulletinNumber)) {
    headParts.push(`${rec.bulletinNumber} publicou;`);
  }
  if (rec.recordType && !joinedText.slice(0, 80).toUpperCase().includes(rec.recordType.toUpperCase())) {
    headParts.push(`${rec.recordType.toUpperCase()} -`);
  }
  const extraHead = headParts.length > 0 ? `${headParts.join(' ')} ` : '';

  if (normalizedParagraphs.length === 0) {
    return {
      prefix: `${monthUpper}/${rec.year}: `,
      bodyParagraphs: [extraHead.trim()].filter(Boolean),
    };
  }

  return {
    prefix: `${monthUpper}/${rec.year}: `,
    bodyParagraphs: [`${extraHead}${normalizedParagraphs[0]}`, ...normalizedParagraphs.slice(1)],
  };
}

export async function generateExtractFiles(
  input: ExtractGenerationInput
): Promise<ExtractGenerationResult> {
  const mode: 'sem_alteracoes' | 'com_alteracoes' =
    input.records.length === 0 ? 'sem_alteracoes' : 'com_alteracoes';

  const safeRg = input.militar.rgPm.replace(/[^a-zA-Z0-9_-]/g, '_');
  const baseName = `extrato_${safeRg}_${input.extractId}`;
  const pdfPath = path.resolve(input.outputDir, `${baseName}.pdf`);
  const docxPath = path.resolve(input.outputDir, `${baseName}.docx`);

  await Promise.all([
    generatePdfFile(pdfPath, input),
    generateDocxFile(docxPath, input),
  ]);

  return { mode, pdfPath, docxPath };
}

async function generatePdfFile(
  filePath: string,
  input: ExtractGenerationInput
): Promise<void> {
  const { militar, records, settings } = input;
  const grouped = groupRecordsByCategory(records);
  const pmmtCrest = loadCrestBuffer(CREST_PMMT_PATH);
  const mtCrest = loadCrestBuffer(CREST_MT_PATH);

  return new Promise((resolve, reject) => {
    const FRAME_X = 42;
    const FRAME_Y = 26;
    const FRAME_W = 511.28; // A4 width 595.28 - 2*42
    const FRAME_H = 789.89; // A4 height 841.89 - 2*26
    const CONTENT_X = 52;
    const CONTENT_W = 491.28;

    const doc = new PDFDocument({
      size: 'A4',
      margins: { top: 62, bottom: 38, left: CONTENT_X, right: CONTENT_X },
      bufferPages: true,
      info: {
        Title: `EXTRATO DE ALTERAÇÕES - ${militar.rank} ${militar.fullName}`,
        Author: 'SISTEMA DE GESTÃO ADMINISTRATIVA – PMMT',
      },
    });

    const stream = fs.createWriteStream(filePath);
    doc.pipe(stream);

    const drawPageBackground = () => {
      const docInternal = doc as unknown as {
        _font?: unknown;
        _fontSource?: string;
        _fontFamily?: string | null;
        _fontSize?: number;
        _wrapper?: unknown;
        _textOptions?: unknown;
      };
      const savedX = doc.x;
      const savedY = doc.y;
      const savedFont = docInternal._font;
      const savedFontSource = docInternal._fontSource;
      const savedFontFamily = docInternal._fontFamily;
      const savedFontSize = docInternal._fontSize;
      const savedWrapper = docInternal._wrapper;
      const savedTextOptions = docInternal._textOptions;

      // 1. Diagonal Watermark "POLÍCIA MILITAR" behind content (without width so LineWrapper is untouched)
      doc.save();
      doc.translate(297.64, 430);
      doc.rotate(-48);
      doc.font('Times-Roman').fontSize(64).fillColor('#DADADA');
      const wmWidth = doc.widthOfString('POLÍCIA MILITAR');
      doc.text('POLÍCIA MILITAR', -wmWidth / 2, -32, {
        lineBreak: false,
      });
      doc.restore();

      // 2. Outer black page frame on every page
      doc.save();
      doc
        .rect(FRAME_X, FRAME_Y, FRAME_W, FRAME_H)
        .lineWidth(0.9)
        .strokeColor('#000000')
        .stroke();
      doc.restore();

      // 3. Restore font, wrapper, and cursor state completely so body justification/font never breaks across pageAdded
      if (savedFontSource) {
        if (savedFontFamily) {
          doc.font(savedFontSource, savedFontFamily);
        } else {
          doc.font(savedFontSource);
        }
      } else if (savedFont) {
        docInternal._font = savedFont;
      }
      if (typeof savedFontSize === 'number') {
        doc.fontSize(savedFontSize);
      }
      doc.fillColor('#000000');
      docInternal._wrapper = savedWrapper;
      docInternal._textOptions = savedTextOptions;
      doc.x = savedX;
      doc.y = savedY;
    };

    doc.on('pageAdded', () => {
      drawPageBackground();
    });

    // Draw Page 1 background
    drawPageBackground();

    // Page 1 Institutional Header Box (Crests + 4 centered lines)
    const headerBoxX = 50;
    const headerBoxY = 33;
    const headerBoxW = 495.28;
    const headerBoxH = 68;

    doc
      .rect(headerBoxX, headerBoxY, headerBoxW, headerBoxH)
      .lineWidth(0.9)
      .strokeColor('#000000')
      .stroke();

    if (pmmtCrest) {
      try {
        doc.image(pmmtCrest, headerBoxX + 6, headerBoxY + 5, { fit: [54, 58], align: 'center', valign: 'center' });
      } catch {
        // ignore invalid image
      }
    }
    if (mtCrest) {
      try {
        doc.image(mtCrest, headerBoxX + headerBoxW - 60, headerBoxY + 6, { fit: [54, 56], align: 'center', valign: 'center' });
      } catch {
        // ignore invalid image
      }
    }

    doc
      .font('Helvetica-Bold')
      .fontSize(10.5)
      .fillColor('#000000')
      .text(settings.institutionHeaderLine1, headerBoxX + 62, headerBoxY + 9, {
        width: headerBoxW - 124,
        align: 'center',
      })
      .text(settings.institutionHeaderLine2, headerBoxX + 62, headerBoxY + 23, {
        width: headerBoxW - 124,
        align: 'center',
      })
      .text(settings.institutionHeaderLine3, headerBoxX + 62, headerBoxY + 37, {
        width: headerBoxW - 124,
        align: 'center',
      })
      .text(settings.institutionHeaderLine4, headerBoxX + 62, headerBoxY + 51, {
        width: headerBoxW - 124,
        align: 'center',
      });

    // Gray shaded title box: EXTRATO DE ALTERAÇÕES
    const titleBoxY = headerBoxY + headerBoxH + 6;
    const titleBoxH = 26;
    doc
      .rect(headerBoxX, titleBoxY, headerBoxW, titleBoxH)
      .fillAndStroke('#E2E4E7', '#000000');

    doc
      .font('Helvetica-BoldOblique')
      .fontSize(13)
      .fillColor('#000000')
      .text('EXTRATO DE ALTERAÇÕES', headerBoxX, titleBoxY + 6, {
        width: headerBoxW,
        align: 'center',
        underline: true,
      });

    // Military Identification Block (matching model lines)
    doc.y = titleBoxY + titleBoxH + 14;
    const idStartY = doc.y;

    doc
      .font('Times-Bold')
      .fontSize(10.5)
      .fillColor('#000000')
      .text('NOME - ', CONTENT_X, idStartY, { continued: true, underline: true })
      .font('Times-Roman')
      .text(`${militar.fullName.toUpperCase()} - `, { continued: true, underline: false })
      .font('Times-Bold')
      .text(militar.rank.toUpperCase(), { continued: false, underline: false });

    doc
      .font('Times-Bold')
      .fontSize(10.5)
      .text('RG PM - ', CONTENT_X, idStartY, {
        width: CONTENT_W - 72,
        align: 'right',
        underline: true,
        lineBreak: false,
      });
    doc
      .font('Times-Roman')
      .fontSize(10.5)
      .text(militar.rgPm, CONTENT_X, idStartY, {
        width: CONTENT_W,
        align: 'right',
      });

    doc.moveDown(0.35);

    const incStr = `${militar.inclusionDate || 'Não informado'}${
      militar.inclusionBulletin ? `. ${militar.inclusionBulletin}` : ''
    }`;
    const upmStr = militar.upm || 'Não informado';

    doc
      .font('Times-Bold')
      .fontSize(10.5)
      .text('INCLUSÃO - ', CONTENT_X, doc.y, { continued: true, underline: true })
      .font('Times-Roman')
      .text(`${incStr}   `, { continued: true, underline: false })
      .font('Times-Bold')
      .text('UPM - ', { continued: true, underline: true })
      .font('Times-Roman')
      .text(upmStr, { width: CONTENT_W, underline: false });

    doc.moveDown(0.35);

    doc
      .font('Times-Bold')
      .fontSize(10.5)
      .text('CLASSIFICAÇÃO DE COMPORTAMENTO - ', CONTENT_X, doc.y, {
        continued: true,
        underline: true,
      })
      .font('Times-Roman')
      .text(formatBehaviorSentence(militar.behavior), {
        width: CONTENT_W,
        underline: false,
      });

    doc.moveDown(0.8);

    const ensureSpace = (needed: number) => {
      if (doc.y + needed > doc.page.height - 44) {
        doc.addPage();
      }
    };

    const drawSectionBanner = (title: string) => {
      ensureSpace(46);
      const y = doc.y + 2;
      doc
        .moveTo(50, y)
        .lineTo(545.28, y)
        .lineWidth(1.5)
        .strokeColor('#000000')
        .stroke();

      doc
        .font('Helvetica-Bold')
        .fontSize(10.5)
        .fillColor('#000000')
        .text(title, CONTENT_X, y + 5, {
          width: CONTENT_W,
          align: 'center',
          underline: true,
        });

      const bottomLineY = y + 20;
      doc
        .moveTo(50, bottomLineY)
        .lineTo(545.28, bottomLineY)
        .lineWidth(0.75)
        .strokeColor('#000000')
        .stroke();

      doc.y = bottomLineY + 10;
    };

    const primaryIds = new Set<AlterationCategoryId>(['elogio', 'punicao']);

    // 1. Primary categories (ELOGIO, PUNIÇÕES DISCIPLINARES) + any secondary category WITH records
    const bannerCategories = ALTERATION_CATEGORIES.filter(
      (c) => primaryIds.has(c.id) || (grouped.get(c.id)?.length ?? 0) > 0
    );

    // 2. Secondary categories WITHOUT records (always listed concisely at the bottom)
    const emptyInlineCategories = ALTERATION_CATEGORIES.filter(
      (c) => !primaryIds.has(c.id) && (grouped.get(c.id)?.length ?? 0) === 0
    );

    for (const cat of bannerCategories) {
      const catRecords = grouped.get(cat.id) ?? [];
      drawSectionBanner(cat.sectionTitle);

      if (catRecords.length === 0) {
        ensureSpace(22);
        doc
          .font('Times-Roman')
          .fontSize(10.5)
          .fillColor('#000000')
          .text('Sem alteração.', CONTENT_X, doc.y, { width: CONTENT_W });
        doc.moveDown(0.9);
        continue;
      }

      let currentYear = -1;
      for (const rec of catRecords) {
        if (rec.year !== currentYear) {
          currentYear = rec.year;
          ensureSpace(28);
          doc
            .font('Times-Bold')
            .fontSize(10.5)
            .fillColor('#000000')
            .text(`ANO ${rec.year}`, CONTENT_X, doc.y, { width: CONTENT_W });
          doc.moveDown(0.45);
        }

        const { prefix, bodyParagraphs } = formatRecordPrefixAndBody(rec);
        ensureSpace(34);

        const paragraphsToRender = bodyParagraphs.length > 0 ? bodyParagraphs : [''];
        paragraphsToRender.forEach((paraText, pIdx) => {
          if (pIdx > 0) ensureSpace(24);
          if (pIdx === 0 && prefix) {
            doc
              .font('Times-Bold')
              .fontSize(10.5)
              .fillColor('#000000')
              .text(prefix, CONTENT_X, doc.y, {
                width: CONTENT_W,
                align: 'justify',
                continued: Boolean(paraText),
                lineGap: 1.5,
              });
            if (paraText) {
              doc
                .font('Times-Roman')
                .text(paraText, {
                  width: CONTENT_W,
                  align: 'justify',
                  continued: false,
                  lineGap: 1.5,
                });
            }
          } else {
            doc
              .font('Times-Roman')
              .fontSize(10.5)
              .fillColor('#000000')
              .text(paraText, CONTENT_X, doc.y, {
                width: CONTENT_W,
                align: 'justify',
                lineGap: 1.5,
              });
          }
          if (pIdx < paragraphsToRender.length - 1) {
            doc.moveDown(0.3);
          }
        });

        doc.moveDown(0.6);
      }

      doc.moveDown(0.5);
    }

    if (emptyInlineCategories.length > 0) {
      ensureSpace(40);
      doc
        .moveTo(50, doc.y)
        .lineTo(545.28, doc.y)
        .lineWidth(0.9)
        .strokeColor('#000000')
        .stroke();
      doc.y += 8;

      for (const cat of emptyInlineCategories) {
        ensureSpace(18);
        doc
          .font('Times-Bold')
          .fontSize(10)
          .fillColor('#000000')
          .text(cat.sectionTitle, CONTENT_X, doc.y, {
            width: CONTENT_W,
            underline: true,
            continued: true,
            lineGap: 1.5,
          })
          .font('Times-Roman')
          .text(' – Sem alteração.', {
            width: CONTENT_W,
            underline: false,
            continued: false,
            lineGap: 1.5,
          });
        doc.moveDown(0.2);
      }
      doc.moveDown(0.5);
    }

    // Closing & Signature block (separated by horizontal rule as in Page 11)
    ensureSpace(145);
    doc
      .moveTo(50, doc.y + 4)
      .lineTo(545.28, doc.y + 4)
      .lineWidth(0.9)
      .strokeColor('#000000')
      .stroke();
    doc.y += 14;

    const closingParagraphs = normalizeParagraphs(input.closingText);
    (closingParagraphs.length > 0 ? closingParagraphs : [input.closingText]).forEach((para, idx, arr) => {
      doc
        .font('Times-Roman')
        .fontSize(10.5)
        .fillColor('#000000')
        .text(para, CONTENT_X, doc.y, {
          width: CONTENT_W,
          align: 'justify',
          indent: idx === 0 ? 36 : 0,
          lineGap: 1.8,
        });
      if (idx < arr.length - 1) doc.moveDown(0.35);
    });

    doc.moveDown(1.1);
    doc
      .font('Times-Roman')
      .fontSize(10.5)
      .text(`${settings.unitLocation}, ${input.locationDate}.`, CONTENT_X, doc.y, {
        width: CONTENT_W,
        align: 'right',
      });

    doc.moveDown(1.8);
    doc
      .font('Times-Italic')
      .fontSize(10)
      .fillColor('#000000')
      .text('(Assinado Eletronicamente)', CONTENT_X, doc.y, {
        width: CONTENT_W,
        align: 'center',
        underline: true,
      });

    doc
      .font('Times-Bold')
      .fontSize(10.5)
      .fillColor('#000000')
      .text(
        `${input.commanderName} - ${input.commanderRank} - RG PM ${input.commanderRgPm}`,
        CONTENT_X,
        doc.y + 2,
        {
          width: CONTENT_W,
          align: 'center',
        }
      );

    doc
      .font('Times-Roman')
      .fontSize(10.5)
      .text(input.commanderTitle, CONTENT_X, doc.y + 2, {
        width: CONTENT_W,
        align: 'center',
      });

    // Draw continuation headers safely onto pages 2..N after all body text layout finishes
    const range = doc.bufferedPageRange();
    const contText = `Cont... das Alterações do ${militar.rank} ${splitNameAndSurNameStyle(militar.fullName)}`;
    for (let pIdx = 1; pIdx < range.count; pIdx++) {
      doc.switchToPage(range.start + pIdx);
      const flsText = `Fls. ${pIdx + 1}`;
      doc
        .font('Helvetica-Bold')
        .fontSize(10)
        .fillColor('#000000')
        .text(contText, CONTENT_X, 35, {
          width: 410,
          underline: true,
          lineBreak: false,
        });
      doc
        .font('Helvetica-Bold')
        .fontSize(10)
        .fillColor('#000000')
        .text(flsText, CONTENT_X, 35, {
          width: CONTENT_W,
          align: 'right',
          lineBreak: false,
        });
    }

    doc.end();
    stream.on('finish', resolve);
    stream.on('error', reject);
  });
}

async function generateDocxFile(
  filePath: string,
  input: ExtractGenerationInput
): Promise<void> {
  const { militar, records, settings } = input;
  const grouped = groupRecordsByCategory(records);
  const pmmtCrest = loadCrestBuffer(CREST_PMMT_PATH);
  const mtCrest = loadCrestBuffer(CREST_MT_PATH);

  const headerCells: TableCell[] = [
    new TableCell({
      width: { size: 15, type: WidthType.PERCENTAGE },
      borders: {
        top: { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' },
        bottom: { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' },
        left: { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' },
        right: { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' },
      },
      children: [
        new Paragraph({
          alignment: AlignmentType.CENTER,
          children: pmmtCrest
            ? [
                new ImageRun({
                  data: pmmtCrest,
                  transformation: { width: 54, height: 58 },
                  type: 'jpg',
                }),
              ]
            : [],
        }),
      ],
    }),
    new TableCell({
      width: { size: 70, type: WidthType.PERCENTAGE },
      borders: {
        top: { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' },
        bottom: { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' },
        left: { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' },
        right: { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' },
      },
      children: [
        settings.institutionHeaderLine1,
        settings.institutionHeaderLine2,
        settings.institutionHeaderLine3,
        settings.institutionHeaderLine4,
      ].map(
        (line) =>
          new Paragraph({
            alignment: AlignmentType.CENTER,
            spacing: { before: 20, after: 20 },
            children: [
              new TextRun({
                text: line,
                bold: true,
                font: 'Arial',
                size: 20,
                color: '000000',
              }),
            ],
          })
      ),
    }),
    new TableCell({
      width: { size: 15, type: WidthType.PERCENTAGE },
      borders: {
        top: { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' },
        bottom: { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' },
        left: { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' },
        right: { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' },
      },
      children: [
        new Paragraph({
          alignment: AlignmentType.CENTER,
          children: mtCrest
            ? [
                new ImageRun({
                  data: mtCrest,
                  transformation: { width: 54, height: 54 },
                  type: 'jpg',
                }),
              ]
            : [],
        }),
      ],
    }),
  ];

  const headerBoxTable = new Table({
    width: { size: 100, type: WidthType.PERCENTAGE },
    borders: {
      top: { style: BorderStyle.SINGLE, size: 6, color: '000000' },
      bottom: { style: BorderStyle.SINGLE, size: 6, color: '000000' },
      left: { style: BorderStyle.SINGLE, size: 6, color: '000000' },
      right: { style: BorderStyle.SINGLE, size: 6, color: '000000' },
      insideHorizontal: { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' },
      insideVertical: { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' },
    },
    rows: [new TableRow({ children: headerCells })],
  });

  const titleBannerTable = new Table({
    width: { size: 100, type: WidthType.PERCENTAGE },
    rows: [
      new TableRow({
        children: [
          new TableCell({
            shading: { fill: 'E2E4E7' },
            borders: {
              top: { style: BorderStyle.SINGLE, size: 6, color: '000000' },
              bottom: { style: BorderStyle.SINGLE, size: 6, color: '000000' },
              left: { style: BorderStyle.SINGLE, size: 6, color: '000000' },
              right: { style: BorderStyle.SINGLE, size: 6, color: '000000' },
            },
            children: [
              new Paragraph({
                alignment: AlignmentType.CENTER,
                spacing: { before: 80, after: 80 },
                children: [
                  new TextRun({
                    text: 'EXTRATO DE ALTERAÇÕES',
                    bold: true,
                    italics: true,
                    underline: { type: UnderlineType.SINGLE },
                    font: 'Arial',
                    size: 26,
                    color: '000000',
                  }),
                ],
              }),
            ],
          }),
        ],
      }),
    ],
  });

  const incStr = `${militar.inclusionDate || 'Não informado'}${
    militar.inclusionBulletin ? `. ${militar.inclusionBulletin}` : ''
  }`;

  const children: Array<Paragraph | Table> = [
    headerBoxTable,
    new Paragraph({ text: '', spacing: { before: 40, after: 40 } }),
    titleBannerTable,
    new Paragraph({
      spacing: { before: 200, after: 80 },
      tabStops: [{ type: TabStopType.RIGHT, position: TabStopPosition.MAX }],
      children: [
        new TextRun({
          text: 'NOME',
          bold: true,
          underline: { type: UnderlineType.SINGLE },
          font: 'Times New Roman',
          size: 21,
        }),
        new TextRun({
          text: ` - ${militar.fullName.toUpperCase()} - `,
          font: 'Times New Roman',
          size: 21,
        }),
        new TextRun({
          text: militar.rank.toUpperCase(),
          bold: true,
          font: 'Times New Roman',
          size: 21,
        }),
        new TextRun({
          text: '\t',
        }),
        new TextRun({
          text: 'RG PM',
          bold: true,
          underline: { type: UnderlineType.SINGLE },
          font: 'Times New Roman',
          size: 21,
        }),
        new TextRun({
          text: ` - ${militar.rgPm}`,
          font: 'Times New Roman',
          size: 21,
        }),
      ],
    }),
    new Paragraph({
      spacing: { before: 40, after: 80 },
      children: [
        new TextRun({
          text: 'INCLUSÃO',
          bold: true,
          underline: { type: UnderlineType.SINGLE },
          font: 'Times New Roman',
          size: 21,
        }),
        new TextRun({
          text: ` - ${incStr}   `,
          font: 'Times New Roman',
          size: 21,
        }),
        new TextRun({
          text: 'UPM',
          bold: true,
          underline: { type: UnderlineType.SINGLE },
          font: 'Times New Roman',
          size: 21,
        }),
        new TextRun({
          text: ` - ${militar.upm || 'Não informado'}`,
          font: 'Times New Roman',
          size: 21,
        }),
      ],
    }),
    new Paragraph({
      spacing: { before: 40, after: 180 },
      children: [
        new TextRun({
          text: 'CLASSIFICAÇÃO DE COMPORTAMENTO',
          bold: true,
          underline: { type: UnderlineType.SINGLE },
          font: 'Times New Roman',
          size: 21,
        }),
        new TextRun({
          text: ` - ${formatBehaviorSentence(militar.behavior)}`,
          font: 'Times New Roman',
          size: 21,
        }),
      ],
    }),
  ];

  const primaryIds = new Set<AlterationCategoryId>(['elogio', 'punicao']);
  const bannerCategories = ALTERATION_CATEGORIES.filter(
    (c) => primaryIds.has(c.id) || (grouped.get(c.id)?.length ?? 0) > 0
  );
  const emptyInlineCategories = ALTERATION_CATEGORIES.filter(
    (c) => !primaryIds.has(c.id) && (grouped.get(c.id)?.length ?? 0) === 0
  );

  for (const cat of bannerCategories) {
    const catRecords = grouped.get(cat.id) ?? [];

    children.push(
      new Paragraph({
        alignment: AlignmentType.CENTER,
        spacing: { before: 160, after: 120 },
        border: {
          top: { style: BorderStyle.SINGLE, size: 12, color: '000000' },
          bottom: { style: BorderStyle.SINGLE, size: 6, color: '000000' },
        },
        children: [
          new TextRun({
            text: cat.sectionTitle,
            bold: true,
            underline: { type: UnderlineType.SINGLE },
            font: 'Arial',
            size: 21,
            color: '000000',
          }),
        ],
      })
    );

    if (catRecords.length === 0) {
      children.push(
        new Paragraph({
          spacing: { before: 60, after: 140 },
          children: [
            new TextRun({
              text: 'Sem alteração.',
              font: 'Times New Roman',
              size: 21,
            }),
          ],
        })
      );
      continue;
    }

    let currentYear = -1;
    for (const rec of catRecords) {
      if (rec.year !== currentYear) {
        currentYear = rec.year;
        children.push(
          new Paragraph({
            spacing: { before: 140, after: 80 },
            children: [
              new TextRun({
                text: `ANO ${rec.year}`,
                bold: true,
                font: 'Times New Roman',
                size: 21,
                color: '000000',
              }),
            ],
          })
        );
      }

      const { prefix, bodyParagraphs } = formatRecordPrefixAndBody(rec);
      const docxParas = bodyParagraphs.length > 0 ? bodyParagraphs : [''];
      docxParas.forEach((paraText, pIdx) => {
        const runs: TextRun[] = [];
        if (pIdx === 0 && prefix) {
          runs.push(
            new TextRun({
              text: prefix,
              bold: true,
              font: 'Times New Roman',
              size: 21,
            })
          );
        }
        if (paraText) {
          runs.push(
            new TextRun({
              text: paraText,
              font: 'Times New Roman',
              size: 21,
            })
          );
        }

        children.push(
          new Paragraph({
            alignment: AlignmentType.JUSTIFIED,
            spacing: { before: 40, after: pIdx === docxParas.length - 1 ? 120 : 60 },
            children: runs,
          })
        );
      });
    }
  }

  if (emptyInlineCategories.length > 0) {
    children.push(
      new Paragraph({
        border: { top: { style: BorderStyle.SINGLE, size: 8, color: '000000' } },
        spacing: { before: 160, after: 40 },
        children: [],
      })
    );

    for (const cat of emptyInlineCategories) {
      children.push(
        new Paragraph({
          spacing: { before: 30, after: 30 },
          children: [
            new TextRun({
              text: cat.sectionTitle,
              bold: true,
              underline: { type: UnderlineType.SINGLE },
              font: 'Times New Roman',
              size: 20,
            }),
            new TextRun({
              text: ' – Sem alteração.',
              font: 'Times New Roman',
              size: 20,
            }),
          ],
        })
      );
    }
  }

  // Closing divider + text + signature
  children.push(
    new Paragraph({
      border: { top: { style: BorderStyle.SINGLE, size: 8, color: '000000' } },
      spacing: { before: 180, after: 80 },
      children: [],
    }),
    ...(normalizeParagraphs(input.closingText).length > 0
      ? normalizeParagraphs(input.closingText)
      : [input.closingText]
    ).map(
      (para, idx, arr) => {
        const drafterDisplay = [input.drafterRank, input.drafterName].filter(Boolean).join(' ').trim();
        const runs = splitClosingTextRuns(para, drafterDisplay);
        return new Paragraph({
          alignment: AlignmentType.JUSTIFIED,
          indent: idx === 0 ? { firstLine: 720 } : undefined,
          spacing: { before: 60, after: idx === arr.length - 1 ? 200 : 80 },
          children: runs.map(
            (run) =>
              new TextRun({
                text: run.text,
                bold: Boolean(run.bold),
                italics: Boolean(run.italicUnderline),
                underline: run.italicUnderline ? { type: UnderlineType.SINGLE } : undefined,
                font: 'Times New Roman',
                size: 21,
              })
          ),
        });
      }
    ),
    new Paragraph({
      alignment: AlignmentType.RIGHT,
      spacing: { before: 120, after: 360 },
      children: [
        new TextRun({
          text: `${settings.unitLocation}, ${input.locationDate}.`,
          font: 'Times New Roman',
          size: 21,
        }),
      ],
    }),
    new Paragraph({
      alignment: AlignmentType.CENTER,
      spacing: { after: 40 },
      children: [
        new TextRun({
          text: '(Assinado Eletronicamente)',
          italics: true,
          underline: { type: UnderlineType.SINGLE },
          font: 'Times New Roman',
          size: 20,
        }),
      ],
    }),
    new Paragraph({
      alignment: AlignmentType.CENTER,
      spacing: { after: 40 },
      children: [
        new TextRun({
          text: `${input.commanderName} - ${input.commanderRank} - RG PM ${input.commanderRgPm}`,
          bold: true,
          font: 'Times New Roman',
          size: 21,
        }),
      ],
    }),
    new Paragraph({
      alignment: AlignmentType.CENTER,
      children: [
        new TextRun({
          text: input.commanderTitle,
          font: 'Times New Roman',
          size: 21,
        }),
      ],
    })
  );

  const watermarkParagraph = new Paragraph({
    children: [
      new TextWatermark({
        text: 'POLÍCIA MILITAR',
        font: 'Times New Roman',
        color: 'C8C8C8',
        opacity: 0.35,
        layout: 'diagonal',
      }),
    ],
  });

  const firstHeader = new Header({
    children: [watermarkParagraph],
  });

  const continuationHeader = new Header({
    children: [
      watermarkParagraph,
      new Paragraph({
        tabStops: [{ type: TabStopType.RIGHT, position: TabStopPosition.MAX }],
        spacing: { before: 40, after: 140 },
        children: [
          new TextRun({
            text: `Cont... das Alterações do ${militar.rank} ${splitNameAndSurNameStyle(militar.fullName)}`,
            bold: true,
            underline: { type: UnderlineType.SINGLE },
            font: 'Arial',
            size: 20,
            color: '000000',
          }),
          new TextRun({
            text: '\t',
          }),
          new TextRun({
            text: 'Fls. ',
            bold: true,
            font: 'Arial',
            size: 20,
          }),
          new TextRun({
            children: [PageNumber.CURRENT],
            bold: true,
            font: 'Arial',
            size: 20,
          }),
        ],
      }),
    ],
  });

  const emptyFooter = new Footer({ children: [] });

  const docx = new Document({
    sections: [
      {
        properties: {
          titlePage: true,
          page: {
            margin: { top: 960, bottom: 860, left: 1020, right: 1020 },
            borders: {
              pageBorders: {
                display: PageBorderDisplay.ALL_PAGES,
                offsetFrom: PageBorderOffsetFrom.PAGE,
                zOrder: PageBorderZOrder.FRONT,
              },
              pageBorderTop: { style: BorderStyle.SINGLE, size: 6, space: 20, color: '000000' },
              pageBorderBottom: { style: BorderStyle.SINGLE, size: 6, space: 20, color: '000000' },
              pageBorderLeft: { style: BorderStyle.SINGLE, size: 6, space: 20, color: '000000' },
              pageBorderRight: { style: BorderStyle.SINGLE, size: 6, space: 20, color: '000000' },
            },
          },
        },
        headers: {
          first: firstHeader,
          default: continuationHeader,
        },
        footers: {
          first: emptyFooter,
          default: emptyFooter,
        },
        children,
      },
    ],
  });

  const buffer = await Packer.toBuffer(docx);
  await fs.promises.writeFile(filePath, buffer);
}
