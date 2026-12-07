import fs from 'node:fs';
import path from 'node:path';
import PDFDocument from 'pdfkit';
import {
  AlignmentType,
  BorderStyle,
  Document,
  Packer,
  Paragraph,
  Table,
  TableCell,
  TableRow,
  TextRun,
  UnderlineType,
  WidthType,
} from 'docx';
import {
  calculatePendingLicensePremium,
  calculatePendingVacations,
  calculateServiceTime,
  formatQuinquenioEnjoymentLine,
  pad2,
} from '../src/lib/serviceTime.ts';
import type {
  AverbacaoRecord,
  LicensePremiumQuinquenio,
  Militar,
  VacationRecord,
} from '../src/types/pmmt.ts';

export interface VacationLpGenerationInput {
  extractId: string;
  militar: Militar;
  vacations: VacationRecord[];
  quinquenios: LicensePremiumQuinquenio[];
  averbacoes: AverbacaoRecord[];
  headerLines: string[];
  divisionLabel: string;
  certificateCode?: string;
  referenceDate: string;
  unitLocation: string;
  locationDate: string;
  tercoNote: string;
  commanderName: string;
  commanderRank: string;
  commanderRgPm: string;
  commanderTitle: string;
  drafterName: string;
  drafterRank: string;
  drafterRgPm: string;
  drafterTitle: string;
  drafterUnitTag?: string;
  outputDir: string;
}

export interface VacationLpGenerationResult {
  pdfPath: string;
  docxPath: string;
  serviceTimeFormatted: string;
  effectiveTimeFormatted: string;
  averbadoTimeFormatted: string;
}

interface RichSegment {
  text: string;
  bold?: boolean;
}

function displaySituationLabel(raw: string): string {
  const s = String(raw || '').trim().toUpperCase();
  if (!s || s === 'NADA_CONSTA' || s === 'NADA CONSTA') return 'Nada Consta';
  if (s === 'PENDENTE') return 'Não Gozada';
  if (s === 'PARCIAL') return 'Parcial';
  if (s === 'INTERROMPIDA') return 'Interrompida';
  if (s === 'GOZADA') return 'GOZADA';
  return raw;
}

function buildCertificoSegments(input: VacationLpGenerationInput): RichSegment[] {
  const serviceTime = calculateServiceTime(
    input.militar.inclusionDate,
    input.referenceDate,
    input.averbacoes
  );

  const drafterTag = input.drafterUnitTag?.trim()
    ? ` – ${input.drafterUnitTag.trim()}`
    : input.drafterTitle?.trim()
      ? ` – ${input.drafterTitle.trim()}`
      : '';

  const segs: RichSegment[] = [
    { text: 'CERTIFICO', bold: true },
    {
      text: `, para os devidos fins e legais efeitos que de acordo com as pesquisas realizadas pelo ${input.drafterRank} ${input.drafterName}${drafterTag}, junto ao banco de dados da ${input.divisionLabel || 'Divisão Administrativa'} (Sistema SGPM/Folhas de Alterações), onde consta que o `,
    },
    { text: `${input.militar.rank.toUpperCase()} ${input.militar.fullName.toUpperCase()}`, bold: true },
    { text: ', portador do RG PM MT nº ' },
    { text: input.militar.rgPm || 'Não informado', bold: true },
    { text: ', e matrícula funcional nº ' },
    { text: input.militar.matricula?.trim() || 'Não informada', bold: true },
    {
      text: `, incluiu no estado efetivo da PMMT desde: ${serviceTime.inclusionDateFormatted}, possui tempo de efetivo serviço até esta data. De `,
    },
    { text: `${serviceTime.formattedTotal}`, bold: true },
  ];

  if (serviceTime.hasAverbacao) {
    segs.push({
      text: ` (sendo ${serviceTime.formattedEffective} de efetivo serviço somados a ${serviceTime.formattedAverbado} de tempo averbado)`,
    });
  }

  segs.push({ text: '. Possui ainda as pendências abaixo especificado:' });
  return segs;
}

function buildVacationSummarySegments(vacations: VacationRecord[]): RichSegment[] {
  const { pendingCount, summaryText } = calculatePendingVacations(vacations);
  if (pendingCount === 0) {
    return [{ text: summaryText }];
  }
  const match = summaryText.match(/^(Consta que o referido militar )(deixou de gozar .+?)(, referente.*)$/);
  if (!match) return [{ text: summaryText }];
  return [
    { text: match[1] },
    { text: match[2], bold: true },
    { text: match[3] },
  ];
}

function buildLpSummarySegments(quinquenios: LicensePremiumQuinquenio[]): RichSegment[] {
  const { pendingDays, summaryText } = calculatePendingLicensePremium(quinquenios);
  if (pendingDays === 0 || quinquenios.length === 0) {
    return [{ text: summaryText }];
  }
  const match = summaryText.match(/^(Consta que o referido militar )(deixou de gozar .+?)(, referente.*)$/);
  if (!match) return [{ text: summaryText }];
  return [
    { text: match[1] },
    { text: match[2], bold: true },
    { text: match[3] },
  ];
}

/**
 * Draws a rich-text (mixed regular/bold) paragraph in PDFKit without using `continued: true`
 * so justified word spacing stays completely uniform and predictable.
 */
function drawRichJustifiedParagraph(
  doc: PDFKit.PDFDocument,
  segments: RichSegment[],
  x: number,
  width: number,
  options: {
    fontSize?: number;
    lineHeight?: number;
    firstLineIndent?: number;
    align?: 'justify' | 'left';
    ensurePageSpace?: (neededHeight: number) => void;
  } = {}
) {
  const fontSize = options.fontSize ?? 10.5;
  const lineHeight = options.lineHeight ?? fontSize * 1.32;
  const firstLineIndent = options.firstLineIndent ?? 0;
  const align = options.align ?? 'justify';

  interface WordToken {
    text: string;
    bold: boolean;
    width: number;
    joinLeft: boolean;
  }

  const tokens: WordToken[] = [];
  let prevEndedWithSpace = true;

  for (const seg of segments) {
    if (!seg.text) continue;
    const parts = seg.text.split(/(\s+)/);
    doc.font(seg.bold ? 'Times-Bold' : 'Times-Roman').fontSize(fontSize);
    for (const part of parts) {
      if (!part) continue;
      if (/^\s+$/.test(part)) {
        prevEndedWithSpace = true;
        continue;
      }
      tokens.push({
        text: part,
        bold: Boolean(seg.bold),
        width: doc.widthOfString(part),
        joinLeft: tokens.length > 0 && !prevEndedWithSpace,
      });
      prevEndedWithSpace = false;
    }
  }

  if (tokens.length === 0) return;

  doc.font('Times-Roman').fontSize(fontSize);
  const spaceWidth = doc.widthOfString(' ');

  // Group attached tokens (e.g. bold "CERTIFICO" + regular ",") into atomic clusters so punctuation never wraps onto a new line
  interface WordCluster {
    parts: WordToken[];
    width: number;
  }
  const clusters: WordCluster[] = [];
  for (const tok of tokens) {
    if (tok.joinLeft && clusters.length > 0) {
      const prev = clusters[clusters.length - 1];
      prev.parts.push(tok);
      prev.width += tok.width;
    } else {
      clusters.push({ parts: [tok], width: tok.width });
    }
  }

  const lines: Array<{ clusters: WordCluster[]; indent: number }> = [];
  let currentClusters: WordCluster[] = [];
  let currentWidth = 0;
  let lineIndex = 0;

  const maxWidthForLine = (idx: number) => (idx === 0 ? width - firstLineIndent : width);

  for (const cluster of clusters) {
    const maxW = maxWidthForLine(lineIndex);
    const addedW = currentClusters.length === 0 ? cluster.width : spaceWidth + cluster.width;
    if (currentClusters.length > 0 && currentWidth + addedW > maxW) {
      lines.push({
        clusters: currentClusters,
        indent: lineIndex === 0 ? firstLineIndent : 0,
      });
      lineIndex += 1;
      currentClusters = [cluster];
      currentWidth = cluster.width;
    } else {
      currentClusters.push(cluster);
      currentWidth += addedW;
    }
  }

  if (currentClusters.length > 0) {
    lines.push({
      clusters: currentClusters,
      indent: lineIndex === 0 ? firstLineIndent : 0,
    });
  }

  lines.forEach((line, idx) => {
    if (options.ensurePageSpace) {
      options.ensurePageSpace(lineHeight + 4);
    }
    const y = doc.y;
    const isLastLine = idx === lines.length - 1;
    const lineStartX = x + line.indent;
    const availW = width - line.indent;
    const totalWordsW = line.clusters.reduce((acc, c) => acc + c.width, 0);
    const gaps = line.clusters.length - 1;

    let gapW = spaceWidth;
    if (align === 'justify' && !isLastLine && gaps > 0) {
      const naturalW = totalWordsW + gaps * spaceWidth;
      const extra = availW - naturalW;
      if (extra > 0 && extra <= availW * 0.45) {
        gapW = (availW - totalWordsW) / gaps;
      }
    }

    let curX = lineStartX;
    for (let cIdx = 0; cIdx < line.clusters.length; cIdx++) {
      const cluster = line.clusters[cIdx];
      for (const w of cluster.parts) {
        doc
          .font(w.bold ? 'Times-Bold' : 'Times-Roman')
          .fontSize(fontSize)
          .fillColor('#000000')
          .text(w.text, curX, y, { lineBreak: false });
        curX += w.width;
      }
      curX += gapW;
    }

    doc.x = x;
    doc.y = y + lineHeight;
  });
}

export async function generateVacationLpFiles(
  input: VacationLpGenerationInput
): Promise<VacationLpGenerationResult> {
  const safeRg = (input.militar.rgPm || 'SEM_RG').replace(/[^a-zA-Z0-9_-]/g, '_');
  const baseName = `extrato_ferias_lp_${safeRg}_${input.extractId}`;
  const pdfPath = path.resolve(input.outputDir, `${baseName}.pdf`);
  const docxPath = path.resolve(input.outputDir, `${baseName}.docx`);

  const serviceTime = calculateServiceTime(
    input.militar.inclusionDate,
    input.referenceDate,
    input.averbacoes
  );

  await Promise.all([
    generateVacationPdf(pdfPath, input),
    generateVacationDocx(docxPath, input),
  ]);

  return {
    pdfPath,
    docxPath,
    serviceTimeFormatted: serviceTime.formattedTotal,
    effectiveTimeFormatted: serviceTime.formattedEffective,
    averbadoTimeFormatted: serviceTime.formattedAverbado,
  };
}

async function generateVacationPdf(
  filePath: string,
  input: VacationLpGenerationInput
): Promise<void> {
  const CONTENT_X = 48;
  const CONTENT_W = 595.28 - 96; // 499.28pt
  const TOP_MARGIN = 34;
  const BOTTOM_LIMIT = 841.89 - 40;

  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({
      size: 'A4',
      margins: { top: TOP_MARGIN, bottom: 40, left: CONTENT_X, right: CONTENT_X },
      bufferPages: true,
      info: {
        Title: `EXTRATO DE FÉRIAS E LICENÇA PRÊMIO - ${input.militar.rank} ${input.militar.fullName}`,
        Author: 'SISTEMA DE GESTÃO ADMINISTRATIVA – PMMT',
      },
    });

    const stream = fs.createWriteStream(filePath);
    doc.pipe(stream);

    const ensureSpace = (needed: number) => {
      if (doc.y + needed > BOTTOM_LIMIT) {
        doc.addPage();
        doc.y = TOP_MARGIN;
      }
    };

    // 1. Centered Institutional Header (matching reference screenshot)
    doc.y = TOP_MARGIN;
    const cleanHeaderLines = input.headerLines.map((l) => l.trim()).filter(Boolean);
    for (const line of cleanHeaderLines) {
      doc
        .font('Times-Bold')
        .fontSize(11.5)
        .fillColor('#000000')
        .text(line, CONTENT_X, doc.y, {
          width: CONTENT_W,
          align: 'center',
        });
    }
    if (input.divisionLabel.trim()) {
      doc.moveDown(0.55);
      doc
        .font('Times-Bold')
        .fontSize(11.5)
        .fillColor('#000000')
        .text(input.divisionLabel.trim(), CONTENT_X, doc.y, {
          width: CONTENT_W,
          align: 'center',
        });
    }

    if (input.certificateCode?.trim()) {
      doc.moveDown(0.55);
      doc
        .font('Times-Bold')
        .fontSize(11.5)
        .fillColor('#000000')
        .text(input.certificateCode.trim(), CONTENT_X, doc.y, {
          width: CONTENT_W,
          align: 'center',
          underline: true,
        });
    }

    doc.moveDown(0.7);

    // 2. CERTIFICO Paragraph
    drawRichJustifiedParagraph(doc, buildCertificoSegments(input), CONTENT_X, CONTENT_W, {
      fontSize: 10.5,
      lineHeight: 14,
      firstLineIndent: 36,
      align: 'justify',
      ensurePageSpace: ensureSpace,
    });

    doc.moveDown(0.75);

    // 3. SECTION 01. FÉRIAS REGULAMENTARES:
    ensureSpace(70);
    doc
      .font('Times-Bold')
      .fontSize(10.5)
      .fillColor('#000000')
      .text('01. FÉRIAS REGULAMENTARES:', CONTENT_X, doc.y, {
        width: CONTENT_W,
        align: 'center',
      });
    doc.moveDown(0.55);

    drawRichJustifiedParagraph(
      doc,
      buildVacationSummarySegments(input.vacations),
      CONTENT_X,
      CONTENT_W,
      {
        fontSize: 10.5,
        lineHeight: 14,
        firstLineIndent: 36,
        align: 'left',
        ensurePageSpace: ensureSpace,
      }
    );

    doc.moveDown(0.65);

    // 4-column Férias Table (Período: Start | À | End, Situação, Boletim, A contar de)
    const COL_START = 74;
    const COL_AT = 22;
    const COL_END = 74;
    const COL_PERIOD = COL_START + COL_AT + COL_END; // 170
    const COL_SIT = 82;
    const COL_BI = 155;
    const COL_COUNT = CONTENT_W - COL_PERIOD - COL_SIT - COL_BI; // ~92.28

    const drawVacTableHeader = () => {
      const headerH = 28;
      ensureSpace(headerH + 18);
      const y = doc.y;

      doc.lineWidth(0.75).strokeColor('#000000');
      doc.rect(CONTENT_X, y, COL_PERIOD, headerH).stroke();
      doc.rect(CONTENT_X + COL_PERIOD, y, COL_SIT, headerH).stroke();
      doc.rect(CONTENT_X + COL_PERIOD + COL_SIT, y, COL_BI, headerH).stroke();
      doc.rect(CONTENT_X + COL_PERIOD + COL_SIT + COL_BI, y, COL_COUNT, headerH).stroke();

      doc.font('Times-Bold').fontSize(9.5).fillColor('#000000');
      doc.text('PERÍODO AQUISITIVO', CONTENT_X + 3, y + 9, { width: COL_PERIOD - 6, align: 'center' });
      doc.text('SITUAÇÃO', CONTENT_X + COL_PERIOD + 3, y + 9, { width: COL_SIT - 6, align: 'center' });
      doc.text('BOLETIM DE PUBLICAÇÃO', CONTENT_X + COL_PERIOD + COL_SIT + 3, y + 9, {
        width: COL_BI - 6,
        align: 'center',
      });
      doc.text('A CONTAR DE', CONTENT_X + COL_PERIOD + COL_SIT + COL_BI + 3, y + 9, {
        width: COL_COUNT - 6,
        align: 'center',
      });

      doc.y = y + headerH;
    };

    if (input.vacations.length === 0) {
      drawVacTableHeader();
      const rowH = 22;
      const y = doc.y;
      doc.rect(CONTENT_X, y, CONTENT_W, rowH).lineWidth(0.75).strokeColor('#000000').stroke();
      doc
        .font('Times-Roman')
        .fontSize(9.5)
        .text('Nenhum período aquisitivo de férias registrado.', CONTENT_X + 6, y + 6, {
          width: CONTENT_W - 12,
          align: 'center',
        });
      doc.y = y + rowH;
    } else {
      drawVacTableHeader();
      for (const vac of input.vacations) {
        const sitLabel = displaySituationLabel(vac.situation);
        const biLabel = vac.bulletinNumber?.trim() || 'Nada Consta';
        const startLabel = vac.startDate?.trim() || 'Nada Consta';

        doc.font('Times-Bold').fontSize(9.5);
        const h1 = doc.heightOfString(vac.periodStart || '-', { width: COL_START - 8, align: 'center' });
        const h2 = doc.heightOfString(vac.periodEnd || '-', { width: COL_END - 8, align: 'center' });
        const h3 = doc.heightOfString(sitLabel, { width: COL_SIT - 8, align: 'center' });
        const h4 = doc.heightOfString(biLabel, { width: COL_BI - 10, align: 'center' });
        const h5 = doc.heightOfString(startLabel, { width: COL_COUNT - 8, align: 'center' });
        const rowH = Math.max(20, Math.ceil(Math.max(h1, h2, h3, h4, h5)) + 10);

        if (doc.y + rowH > BOTTOM_LIMIT) {
          doc.addPage();
          doc.y = TOP_MARGIN;
          drawVacTableHeader();
        }

        const y = doc.y;
        doc.lineWidth(0.75).strokeColor('#000000');
        doc.rect(CONTENT_X, y, COL_START, rowH).stroke();
        doc.rect(CONTENT_X + COL_START, y, COL_AT, rowH).stroke();
        doc.rect(CONTENT_X + COL_START + COL_AT, y, COL_END, rowH).stroke();
        doc.rect(CONTENT_X + COL_PERIOD, y, COL_SIT, rowH).stroke();
        doc.rect(CONTENT_X + COL_PERIOD + COL_SIT, y, COL_BI, rowH).stroke();
        doc.rect(CONTENT_X + COL_PERIOD + COL_SIT + COL_BI, y, COL_COUNT, rowH).stroke();

        doc.font('Times-Bold').fontSize(9.5).fillColor('#000000');
        const centerY = (textH: number) => y + Math.max(4, (rowH - textH) / 2);

        doc.text(vac.periodStart || '-', CONTENT_X + 4, centerY(h1), {
          width: COL_START - 8,
          align: 'center',
        });
        doc.text('À', CONTENT_X + COL_START + 2, centerY(10), {
          width: COL_AT - 4,
          align: 'center',
        });
        doc.text(vac.periodEnd || '-', CONTENT_X + COL_START + COL_AT + 4, centerY(h2), {
          width: COL_END - 8,
          align: 'center',
        });
        doc.text(sitLabel, CONTENT_X + COL_PERIOD + 4, centerY(h3), {
          width: COL_SIT - 8,
          align: 'center',
        });
        doc.text(biLabel, CONTENT_X + COL_PERIOD + COL_SIT + 5, centerY(h4), {
          width: COL_BI - 10,
          align: 'center',
        });
        doc.text(startLabel, CONTENT_X + COL_PERIOD + COL_SIT + COL_BI + 4, centerY(h5), {
          width: COL_COUNT - 8,
          align: 'center',
        });

        doc.y = y + rowH;
      }
    }

    doc.moveDown(1.0);

    // 4. SECTION 02. LICENÇA PRÊMIO:
    ensureSpace(85);
    doc
      .font('Times-Bold')
      .fontSize(10.5)
      .fillColor('#000000')
      .text('02. LICENÇA PRÊMIO:', CONTENT_X, doc.y, {
        width: CONTENT_W,
        align: 'center',
      });
    doc.moveDown(0.55);

    drawRichJustifiedParagraph(
      doc,
      buildLpSummarySegments(input.quinquenios),
      CONTENT_X,
      CONTENT_W,
      {
        fontSize: 10.5,
        lineHeight: 14,
        firstLineIndent: 36,
        align: 'left',
        ensurePageSpace: ensureSpace,
      }
    );

    doc.moveDown(0.65);

    const LP_COL_L = 185;
    const LP_COL_R = CONTENT_W - LP_COL_L;

    const drawLpTableHeader = () => {
      const headerH = 26;
      ensureSpace(headerH + 26);
      const y = doc.y;
      doc.lineWidth(0.75).strokeColor('#000000');
      doc.rect(CONTENT_X, y, LP_COL_L, headerH).stroke();
      doc.rect(CONTENT_X + LP_COL_L, y, LP_COL_R, headerH).stroke();

      doc.font('Times-Bold').fontSize(9.5).fillColor('#000000');
      doc.text('QÜINQÜÊNIO - CONCESSÃO', CONTENT_X + 6, y + 8, { width: LP_COL_L - 12 });
      doc.text('SITUAÇÃO - BOLETIM DE PUBLICAÇÃO', CONTENT_X + LP_COL_L + 6, y + 8, {
        width: LP_COL_R - 12,
      });

      doc.y = y + headerH;
    };

    if (input.quinquenios.length === 0) {
      drawLpTableHeader();
      const rowH = 24;
      const y = doc.y;
      doc.rect(CONTENT_X, y, CONTENT_W, rowH).lineWidth(0.75).strokeColor('#000000').stroke();
      doc
        .font('Times-Roman')
        .fontSize(9.5)
        .text('Nenhum qüinqüênio de Licença Prêmio registrado.', CONTENT_X + 6, y + 7, {
          width: CONTENT_W - 12,
          align: 'center',
        });
      doc.y = y + rowH;
    } else {
      drawLpTableHeader();

      for (const q of input.quinquenios) {
        const leftText = [
          `Quinquênio de ${q.periodStart} à ${q.periodEnd}`,
          q.concessionBulletin?.trim() || 'Concessão não informada',
        ].join('\n');

        const enjoymentLines =
          q.enjoyments && q.enjoyments.length > 0
            ? q.enjoyments.map((ej) => formatQuinquenioEnjoymentLine(ej))
            : [q.concessionBulletin ? 'Não gozou até a presente data.' : 'Nada Consta.'];

        // Allow splitting a tall quinquênio across page break between enjoyment items (like page 1->2 of model)
        let pendingLines = [...enjoymentLines];
        let isContinuation = false;

        while (pendingLines.length > 0) {
          doc.font('Times-Bold').fontSize(9.5);
          const leftH = isContinuation
            ? 0
            : doc.heightOfString(leftText, { width: LP_COL_L - 12, lineGap: 2 });

          const availH = BOTTOM_LIMIT - doc.y;
          if (availH < 40) {
            doc.addPage();
            doc.y = TOP_MARGIN;
            drawLpTableHeader();
          }

          const currentAvail = BOTTOM_LIMIT - doc.y;
          const chunk: string[] = [];
          let rightH = 0;

          for (let idx = 0; idx < pendingLines.length; idx++) {
            const line = pendingLines[idx];
            const h = doc.heightOfString(line, { width: LP_COL_R - 12, lineGap: 1.5 });
            const extraGap = chunk.length > 0 ? 4 : 0;
            if (chunk.length > 0 && rightH + extraGap + h + 14 > currentAvail) {
              break;
            }
            chunk.push(line);
            rightH += extraGap + h;
          }

          if (chunk.length === 0) {
            doc.addPage();
            doc.y = TOP_MARGIN;
            drawLpTableHeader();
            continue;
          }

          pendingLines = pendingLines.slice(chunk.length);
          const rowH = Math.max(28, Math.ceil(Math.max(leftH, rightH)) + 14);
          const y = doc.y;

          doc.lineWidth(0.75).strokeColor('#000000');
          doc.rect(CONTENT_X, y, LP_COL_L, rowH).stroke();
          doc.rect(CONTENT_X + LP_COL_L, y, LP_COL_R, rowH).stroke();

          if (!isContinuation) {
            doc
              .font('Times-Bold')
              .fontSize(9.5)
              .fillColor('#000000')
              .text(leftText, CONTENT_X + 6, y + 7, {
                width: LP_COL_L - 12,
                lineGap: 2,
              });
          }

          let rY = y + 7;
          doc.font('Times-Bold').fontSize(9.5).fillColor('#000000');
          for (const line of chunk) {
            const h = doc.heightOfString(line, { width: LP_COL_R - 12, lineGap: 1.5 });
            doc.text(line, CONTENT_X + LP_COL_L + 6, rY, {
              width: LP_COL_R - 12,
              lineGap: 1.5,
            });
            rY += h + 4;
          }

          doc.y = y + rowH;
          isContinuation = true;

          if (pendingLines.length > 0) {
            doc.addPage();
            doc.y = TOP_MARGIN;
            drawLpTableHeader();
          }
        }
      }
    }

    doc.moveDown(1.05);

    // 5. SECTION 03. TERÇO CONSTITUCIONAL DE FÉRIAS:
    ensureSpace(65);
    doc
      .font('Times-Bold')
      .fontSize(10.5)
      .fillColor('#000000')
      .text('03. TERÇO CONSTITUCIONAL DE FÉRIAS:', CONTENT_X, doc.y, {
        width: CONTENT_W,
        align: 'center',
      });
    doc.moveDown(0.5);

    drawRichJustifiedParagraph(
      doc,
      [{ text: input.tercoNote.trim() }],
      CONTENT_X,
      CONTENT_W,
      {
        fontSize: 10.5,
        lineHeight: 14,
        firstLineIndent: 36,
        align: 'left',
        ensurePageSpace: ensureSpace,
      }
    );

    doc.moveDown(0.85);

    // 6. SECTION 04. AVERBAÇÕES:
    ensureSpace(65);
    doc
      .font('Times-Bold')
      .fontSize(10.5)
      .fillColor('#000000')
      .text('04. AVERBAÇÕES:', CONTENT_X, doc.y, {
        width: CONTENT_W,
        align: 'center',
      });
    doc.moveDown(0.5);

    if (input.averbacoes.length === 0) {
      drawRichJustifiedParagraph(
        doc,
        [{ text: 'Não possui tempo averbado.' }],
        CONTENT_X,
        CONTENT_W,
        {
          fontSize: 10.5,
          lineHeight: 14,
          firstLineIndent: 36,
          align: 'left',
          ensurePageSpace: ensureSpace,
        }
      );
    } else {
      const svc = calculateServiceTime(
        input.militar.inclusionDate,
        input.referenceDate,
        input.averbacoes
      );
      for (const av of input.averbacoes) {
        const parts: string[] = [];
        if (av.years > 0) parts.push(`${av.years} ${av.years === 1 ? 'ano' : 'anos'}`);
        if (av.months > 0) parts.push(`${av.months} ${av.months === 1 ? 'mês' : 'meses'}`);
        if (av.days > 0) parts.push(`${av.days} ${av.days === 1 ? 'dia' : 'dias'}`);
        const tempoStr = parts.join(', ') || '0 dias';
        const originStr = av.origin?.trim() ? `${av.origin.trim()} – ` : '';
        const biStr = av.bulletinNumber?.trim() ? ` (${av.bulletinNumber.trim()})` : '';
        drawRichJustifiedParagraph(
          doc,
          [
            { text: `${originStr}${av.description}: `, bold: true },
            { text: `${tempoStr}${biStr}.` },
          ],
          CONTENT_X,
          CONTENT_W,
          {
            fontSize: 10.5,
            lineHeight: 14,
            firstLineIndent: 36,
            align: 'left',
            ensurePageSpace: ensureSpace,
          }
        );
      }
      drawRichJustifiedParagraph(
        doc,
        [
          {
            text: `Total averbado somado ao tempo de efetivo serviço: ${svc.formattedAverbado} (Total geral: ${svc.formattedTotal}).`,
            bold: true,
          },
        ],
        CONTENT_X,
        CONTENT_W,
        {
          fontSize: 10.5,
          lineHeight: 14,
          firstLineIndent: 36,
          align: 'left',
          ensurePageSpace: ensureSpace,
        }
      );
    }

    doc.moveDown(0.95);

    // 7. Bottom Framed 3-Row Signature Box (Date, Pesquisado e Digitado por, Visto)
    const ROW1_H = 26;
    const ROW2_H = 74;
    const ROW3_H = 74;
    ensureSpace(ROW1_H + ROW2_H + ROW3_H + 8);

    const boxY = doc.y;
    doc.lineWidth(0.8).strokeColor('#000000');
    doc.rect(CONTENT_X, boxY, CONTENT_W, ROW1_H).stroke();
    doc.rect(CONTENT_X, boxY + ROW1_H, CONTENT_W, ROW2_H).stroke();
    doc.rect(CONTENT_X, boxY + ROW1_H + ROW2_H, CONTENT_W, ROW3_H).stroke();

    // Row 1: Location & Date
    doc
      .font('Times-Roman')
      .fontSize(10.5)
      .fillColor('#000000')
      .text(`${input.unitLocation}, ${input.locationDate}.`, CONTENT_X + 6, boxY + 7, {
        width: CONTENT_W - 12,
        align: 'center',
      });

    // Row 2: Pesquisado e Digitado por (Logged-in user / Drafter)
    const r2Y = boxY + ROW1_H;
    doc
      .font('Times-Roman')
      .fontSize(10.5)
      .text('Pesquisado e Digitado por:', CONTENT_X + 6, r2Y + 6);
    doc
      .font('Times-Bold')
      .fontSize(10.5)
      .text('(Assinado Eletronicamente)', CONTENT_X + 6, r2Y + 25, {
        width: CONTENT_W - 12,
        align: 'center',
      });
    doc
      .font('Times-Bold')
      .fontSize(10.5)
      .text(`${input.drafterName} – ${input.drafterRank}`, CONTENT_X + 6, r2Y + 39, {
        width: CONTENT_W - 12,
        align: 'center',
      });
    doc
      .font('Times-Roman')
      .fontSize(10.5)
      .text(input.drafterTitle || 'Auxiliar Administrativo', CONTENT_X + 6, r2Y + 53, {
        width: CONTENT_W - 12,
        align: 'center',
      });

    // Row 3: Visto (Commander)
    const r3Y = r2Y + ROW2_H;
    doc
      .font('Times-Roman')
      .fontSize(10.5)
      .text('Visto:', CONTENT_X + 6, r3Y + 6);
    doc
      .font('Times-Bold')
      .fontSize(10.5)
      .text('(Assinado Eletronicamente)', CONTENT_X + 6, r3Y + 25, {
        width: CONTENT_W - 12,
        align: 'center',
      });
    doc
      .font('Times-Bold')
      .fontSize(10.5)
      .text(`${input.commanderName} – ${input.commanderRank}`, CONTENT_X + 6, r3Y + 39, {
        width: CONTENT_W - 12,
        align: 'center',
      });
    doc
      .font('Times-Roman')
      .fontSize(10.5)
      .text(input.commanderTitle, CONTENT_X + 6, r3Y + 53, {
        width: CONTENT_W - 12,
        align: 'center',
      });

    doc.end();
    stream.on('finish', resolve);
    stream.on('error', reject);
  });
}

async function generateVacationDocx(
  filePath: string,
  input: VacationLpGenerationInput
): Promise<void> {
  const thinBorder = { style: BorderStyle.SINGLE, size: 6, color: '000000' };
  const allBorders = { top: thinBorder, bottom: thinBorder, left: thinBorder, right: thinBorder };

  const toRuns = (segs: RichSegment[], size = 21) =>
    segs.map(
      (s) =>
        new TextRun({
          text: s.text,
          bold: Boolean(s.bold),
          font: 'Times New Roman',
          size,
          color: '000000',
        })
    );

  const headerParagraphs = input.headerLines
    .map((l) => l.trim())
    .filter(Boolean)
    .map(
      (line) =>
        new Paragraph({
          alignment: AlignmentType.CENTER,
          spacing: { before: 0, after: 20 },
          children: [
            new TextRun({
              text: line,
              bold: true,
              font: 'Times New Roman',
              size: 23,
              color: '000000',
            }),
          ],
        })
    );

  if (input.divisionLabel.trim()) {
    headerParagraphs.push(
      new Paragraph({
        alignment: AlignmentType.CENTER,
        spacing: { before: 140, after: 100 },
        children: [
          new TextRun({
            text: input.divisionLabel.trim(),
            bold: true,
            font: 'Times New Roman',
            size: 23,
            color: '000000',
          }),
        ],
      })
    );
  }

  if (input.certificateCode?.trim()) {
    headerParagraphs.push(
      new Paragraph({
        alignment: AlignmentType.CENTER,
        spacing: { before: 80, after: 140 },
        children: [
          new TextRun({
            text: input.certificateCode.trim(),
            bold: true,
            underline: { type: UnderlineType.SINGLE },
            font: 'Times New Roman',
            size: 23,
            color: '000000',
          }),
        ],
      })
    );
  }

  // Férias Table
  const vacRows: TableRow[] = [
    new TableRow({
      tableHeader: true,
      children: [
        new TableCell({
          columnSpan: 3,
          borders: allBorders,
          width: { size: 34, type: WidthType.PERCENTAGE },
          children: [
            new Paragraph({
              alignment: AlignmentType.CENTER,
              spacing: { before: 60, after: 60 },
              children: [new TextRun({ text: 'PERÍODO AQUISITIVO', bold: true, font: 'Times New Roman', size: 19 })],
            }),
          ],
        }),
        new TableCell({
          borders: allBorders,
          width: { size: 17, type: WidthType.PERCENTAGE },
          children: [
            new Paragraph({
              alignment: AlignmentType.CENTER,
              spacing: { before: 60, after: 60 },
              children: [new TextRun({ text: 'SITUAÇÃO', bold: true, font: 'Times New Roman', size: 19 })],
            }),
          ],
        }),
        new TableCell({
          borders: allBorders,
          width: { size: 31, type: WidthType.PERCENTAGE },
          children: [
            new Paragraph({
              alignment: AlignmentType.CENTER,
              spacing: { before: 60, after: 60 },
              children: [new TextRun({ text: 'BOLETIM DE PUBLICAÇÃO', bold: true, font: 'Times New Roman', size: 19 })],
            }),
          ],
        }),
        new TableCell({
          borders: allBorders,
          width: { size: 18, type: WidthType.PERCENTAGE },
          children: [
            new Paragraph({
              alignment: AlignmentType.CENTER,
              spacing: { before: 60, after: 60 },
              children: [new TextRun({ text: 'A CONTAR DE', bold: true, font: 'Times New Roman', size: 19 })],
            }),
          ],
        }),
      ],
    }),
  ];

  if (input.vacations.length === 0) {
    vacRows.push(
      new TableRow({
        children: [
          new TableCell({
            columnSpan: 6,
            borders: allBorders,
            children: [
              new Paragraph({
                alignment: AlignmentType.CENTER,
                spacing: { before: 60, after: 60 },
                children: [
                  new TextRun({
                    text: 'Nenhum período aquisitivo de férias registrado.',
                    font: 'Times New Roman',
                    size: 19,
                  }),
                ],
              }),
            ],
          }),
        ],
      })
    );
  } else {
    for (const v of input.vacations) {
      vacRows.push(
        new TableRow({
          children: [
            new TableCell({
              borders: allBorders,
              width: { size: 15, type: WidthType.PERCENTAGE },
              children: [
                new Paragraph({
                  alignment: AlignmentType.CENTER,
                  spacing: { before: 40, after: 40 },
                  children: [new TextRun({ text: v.periodStart || '-', bold: true, font: 'Times New Roman', size: 19 })],
                }),
              ],
            }),
            new TableCell({
              borders: allBorders,
              width: { size: 4, type: WidthType.PERCENTAGE },
              children: [
                new Paragraph({
                  alignment: AlignmentType.CENTER,
                  spacing: { before: 40, after: 40 },
                  children: [new TextRun({ text: 'À', bold: true, font: 'Times New Roman', size: 19 })],
                }),
              ],
            }),
            new TableCell({
              borders: allBorders,
              width: { size: 15, type: WidthType.PERCENTAGE },
              children: [
                new Paragraph({
                  alignment: AlignmentType.CENTER,
                  spacing: { before: 40, after: 40 },
                  children: [new TextRun({ text: v.periodEnd || '-', bold: true, font: 'Times New Roman', size: 19 })],
                }),
              ],
            }),
            new TableCell({
              borders: allBorders,
              width: { size: 17, type: WidthType.PERCENTAGE },
              children: [
                new Paragraph({
                  alignment: AlignmentType.CENTER,
                  spacing: { before: 40, after: 40 },
                  children: [
                    new TextRun({
                      text: displaySituationLabel(v.situation),
                      bold: true,
                      font: 'Times New Roman',
                      size: 19,
                    }),
                  ],
                }),
              ],
            }),
            new TableCell({
              borders: allBorders,
              width: { size: 31, type: WidthType.PERCENTAGE },
              children: [
                new Paragraph({
                  alignment: AlignmentType.CENTER,
                  spacing: { before: 40, after: 40 },
                  children: [
                    new TextRun({
                      text: v.bulletinNumber?.trim() || 'Nada Consta',
                      bold: true,
                      font: 'Times New Roman',
                      size: 19,
                    }),
                  ],
                }),
              ],
            }),
            new TableCell({
              borders: allBorders,
              width: { size: 18, type: WidthType.PERCENTAGE },
              children: [
                new Paragraph({
                  alignment: AlignmentType.CENTER,
                  spacing: { before: 40, after: 40 },
                  children: [
                    new TextRun({
                      text: v.startDate?.trim() || 'Nada Consta',
                      bold: true,
                      font: 'Times New Roman',
                      size: 19,
                    }),
                  ],
                }),
              ],
            }),
          ],
        })
      );
    }
  }

  // Licença Prêmio Table
  const lpRows: TableRow[] = [
    new TableRow({
      tableHeader: true,
      children: [
        new TableCell({
          borders: allBorders,
          width: { size: 37, type: WidthType.PERCENTAGE },
          children: [
            new Paragraph({
              spacing: { before: 60, after: 60 },
              children: [new TextRun({ text: 'QÜINQÜÊNIO - CONCESSÃO', bold: true, font: 'Times New Roman', size: 19 })],
            }),
          ],
        }),
        new TableCell({
          borders: allBorders,
          width: { size: 63, type: WidthType.PERCENTAGE },
          children: [
            new Paragraph({
              spacing: { before: 60, after: 60 },
              children: [
                new TextRun({
                  text: 'SITUAÇÃO - BOLETIM DE PUBLICAÇÃO',
                  bold: true,
                  font: 'Times New Roman',
                  size: 19,
                }),
              ],
            }),
          ],
        }),
      ],
    }),
  ];

  if (input.quinquenios.length === 0) {
    lpRows.push(
      new TableRow({
        children: [
          new TableCell({
            columnSpan: 2,
            borders: allBorders,
            children: [
              new Paragraph({
                alignment: AlignmentType.CENTER,
                spacing: { before: 60, after: 60 },
                children: [
                  new TextRun({
                    text: 'Nenhum qüinqüênio de Licença Prêmio registrado.',
                    font: 'Times New Roman',
                    size: 19,
                  }),
                ],
              }),
            ],
          }),
        ],
      })
    );
  } else {
    for (const q of input.quinquenios) {
      const enjoyments =
        q.enjoyments && q.enjoyments.length > 0
          ? q.enjoyments.map((e) => formatQuinquenioEnjoymentLine(e))
          : [q.concessionBulletin ? 'Não gozou até a presente data.' : 'Nada Consta.'];

      lpRows.push(
        new TableRow({
          children: [
            new TableCell({
              borders: allBorders,
              width: { size: 37, type: WidthType.PERCENTAGE },
              children: [
                new Paragraph({
                  spacing: { before: 40, after: 20 },
                  children: [
                    new TextRun({
                      text: `Quinquênio de ${q.periodStart} à ${q.periodEnd}`,
                      bold: true,
                      font: 'Times New Roman',
                      size: 19,
                    }),
                  ],
                }),
                new Paragraph({
                  spacing: { before: 0, after: 40 },
                  children: [
                    new TextRun({
                      text: q.concessionBulletin?.trim() || 'Concessão não informada',
                      bold: true,
                      font: 'Times New Roman',
                      size: 19,
                    }),
                  ],
                }),
              ],
            }),
            new TableCell({
              borders: allBorders,
              width: { size: 63, type: WidthType.PERCENTAGE },
              children: enjoyments.map(
                (line, idx) =>
                  new Paragraph({
                    spacing: { before: idx === 0 ? 40 : 20, after: idx === enjoyments.length - 1 ? 40 : 20 },
                    children: [new TextRun({ text: line, bold: true, font: 'Times New Roman', size: 19 })],
                  })
              ),
            }),
          ],
        })
      );
    }
  }

  // Averbações Paragraphs
  const averbParagraphs: Paragraph[] = [];
  if (input.averbacoes.length === 0) {
    averbParagraphs.push(
      new Paragraph({
        indent: { firstLine: 720 },
        spacing: { before: 40, after: 140 },
        children: [new TextRun({ text: 'Não possui tempo averbado.', font: 'Times New Roman', size: 21 })],
      })
    );
  } else {
    const svc = calculateServiceTime(
      input.militar.inclusionDate,
      input.referenceDate,
      input.averbacoes
    );
    for (const av of input.averbacoes) {
      const parts: string[] = [];
      if (av.years > 0) parts.push(`${av.years} ${av.years === 1 ? 'ano' : 'anos'}`);
      if (av.months > 0) parts.push(`${av.months} ${av.months === 1 ? 'mês' : 'meses'}`);
      if (av.days > 0) parts.push(`${av.days} ${av.days === 1 ? 'dia' : 'dias'}`);
      const originStr = av.origin?.trim() ? `${av.origin.trim()} – ` : '';
      const biStr = av.bulletinNumber?.trim() ? ` (${av.bulletinNumber.trim()})` : '';
      averbParagraphs.push(
        new Paragraph({
          indent: { firstLine: 720 },
          spacing: { before: 40, after: 40 },
          children: [
            new TextRun({ text: `${originStr}${av.description}: `, bold: true, font: 'Times New Roman', size: 21 }),
            new TextRun({ text: `${parts.join(', ') || '0 dias'}${biStr}.`, font: 'Times New Roman', size: 21 }),
          ],
        })
      );
    }
    averbParagraphs.push(
      new Paragraph({
        indent: { firstLine: 720 },
        spacing: { before: 40, after: 140 },
        children: [
          new TextRun({
            text: `Total averbado somado ao tempo de efetivo serviço: ${svc.formattedAverbado} (Total geral: ${svc.formattedTotal}).`,
            bold: true,
            font: 'Times New Roman',
            size: 21,
          }),
        ],
      })
    );
  }

  // Bottom 3-row framed signature table
  const signatureBoxTable = new Table({
    width: { size: 100, type: WidthType.PERCENTAGE },
    rows: [
      new TableRow({
        children: [
          new TableCell({
            borders: allBorders,
            children: [
              new Paragraph({
                alignment: AlignmentType.CENTER,
                spacing: { before: 60, after: 60 },
                children: [
                  new TextRun({
                    text: `${input.unitLocation}, ${input.locationDate}.`,
                    font: 'Times New Roman',
                    size: 21,
                  }),
                ],
              }),
            ],
          }),
        ],
      }),
      new TableRow({
        children: [
          new TableCell({
            borders: allBorders,
            children: [
              new Paragraph({
                spacing: { before: 60, after: 120 },
                children: [new TextRun({ text: 'Pesquisado e Digitado por:', font: 'Times New Roman', size: 21 })],
              }),
              new Paragraph({
                alignment: AlignmentType.CENTER,
                spacing: { before: 0, after: 20 },
                children: [new TextRun({ text: '(Assinado Eletronicamente)', bold: true, font: 'Times New Roman', size: 21 })],
              }),
              new Paragraph({
                alignment: AlignmentType.CENTER,
                spacing: { before: 0, after: 20 },
                children: [
                  new TextRun({
                    text: `${input.drafterName} – ${input.drafterRank}`,
                    bold: true,
                    font: 'Times New Roman',
                    size: 21,
                  }),
                ],
              }),
              new Paragraph({
                alignment: AlignmentType.CENTER,
                spacing: { before: 0, after: 80 },
                children: [
                  new TextRun({
                    text: input.drafterTitle || 'Auxiliar Administrativo',
                    font: 'Times New Roman',
                    size: 21,
                  }),
                ],
              }),
            ],
          }),
        ],
      }),
      new TableRow({
        children: [
          new TableCell({
            borders: allBorders,
            children: [
              new Paragraph({
                spacing: { before: 60, after: 120 },
                children: [new TextRun({ text: 'Visto:', font: 'Times New Roman', size: 21 })],
              }),
              new Paragraph({
                alignment: AlignmentType.CENTER,
                spacing: { before: 0, after: 20 },
                children: [new TextRun({ text: '(Assinado Eletronicamente)', bold: true, font: 'Times New Roman', size: 21 })],
              }),
              new Paragraph({
                alignment: AlignmentType.CENTER,
                spacing: { before: 0, after: 20 },
                children: [
                  new TextRun({
                    text: `${input.commanderName} – ${input.commanderRank}`,
                    bold: true,
                    font: 'Times New Roman',
                    size: 21,
                  }),
                ],
              }),
              new Paragraph({
                alignment: AlignmentType.CENTER,
                spacing: { before: 0, after: 80 },
                children: [new TextRun({ text: input.commanderTitle, font: 'Times New Roman', size: 21 })],
              }),
            ],
          }),
        ],
      }),
    ],
  });

  const doc = new Document({
    sections: [
      {
        properties: {
          page: {
            margin: { top: 720, bottom: 720, left: 900, right: 900 },
          },
        },
        children: [
          ...headerParagraphs,
          new Paragraph({
            alignment: AlignmentType.JUSTIFIED,
            indent: { firstLine: 720 },
            spacing: { before: 80, after: 180 },
            children: toRuns(buildCertificoSegments(input), 21),
          }),
          new Paragraph({
            alignment: AlignmentType.CENTER,
            spacing: { before: 120, after: 100 },
            children: [new TextRun({ text: '01. FÉRIAS REGULAMENTARES:', bold: true, font: 'Times New Roman', size: 21 })],
          }),
          new Paragraph({
            indent: { firstLine: 720 },
            spacing: { before: 40, after: 120 },
            children: toRuns(buildVacationSummarySegments(input.vacations), 21),
          }),
          new Table({
            width: { size: 100, type: WidthType.PERCENTAGE },
            rows: vacRows,
          }),
          new Paragraph({
            alignment: AlignmentType.CENTER,
            spacing: { before: 220, after: 100 },
            children: [new TextRun({ text: '02. LICENÇA PRÊMIO:', bold: true, font: 'Times New Roman', size: 21 })],
          }),
          new Paragraph({
            indent: { firstLine: 720 },
            spacing: { before: 40, after: 120 },
            children: toRuns(buildLpSummarySegments(input.quinquenios), 21),
          }),
          new Table({
            width: { size: 100, type: WidthType.PERCENTAGE },
            rows: lpRows,
          }),
          new Paragraph({
            alignment: AlignmentType.CENTER,
            spacing: { before: 220, after: 80 },
            children: [
              new TextRun({
                text: '03. TERÇO CONSTITUCIONAL DE FÉRIAS:',
                bold: true,
                font: 'Times New Roman',
                size: 21,
              }),
            ],
          }),
          new Paragraph({
            indent: { firstLine: 720 },
            spacing: { before: 40, after: 160 },
            children: [new TextRun({ text: input.tercoNote.trim(), font: 'Times New Roman', size: 21 })],
          }),
          new Paragraph({
            alignment: AlignmentType.CENTER,
            spacing: { before: 120, after: 80 },
            children: [new TextRun({ text: '04. AVERBAÇÕES:', bold: true, font: 'Times New Roman', size: 21 })],
          }),
          ...averbParagraphs,
          signatureBoxTable,
        ],
      },
    ],
  });

  const buffer = await Packer.toBuffer(doc);
  fs.writeFileSync(filePath, buffer);
}

// Keep unused pad2 import check clean if needed
void pad2;
