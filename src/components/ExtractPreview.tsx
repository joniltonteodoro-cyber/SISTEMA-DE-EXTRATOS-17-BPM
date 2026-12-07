import React from 'react';
import {
  ALTERATION_CATEGORIES,
  MONTH_NAMES_PT,
  type AlterationCategoryId,
  type AlterationRecord,
  type Militar,
  type SystemSettings,
} from '../types/pmmt';

import { splitClosingTextRuns } from '../lib/closingText';

interface ExtractPreviewProps {
  militar: Militar;
  records: AlterationRecord[];
  settings: SystemSettings;
  locationDate: string;
  commanderName: string;
  commanderRank: string;
  commanderRgPm: string;
  commanderTitle: string;
  drafterName?: string;
  drafterRank?: string;
  closingText: string;
}

function formatBehaviorSentence(behavior: string): string {
  const clean = (behavior || '').trim();
  if (!clean) return 'Não informado.';
  if (/^encontra-se/i.test(clean)) return clean;
  return `Encontra-se no Comportamento “${clean.toUpperCase()}”.`;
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

function formatRecordParts(rec: AlterationRecord): { prefix: string; bodyParagraphs: string[] } {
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

export function ExtractPreview({
  militar,
  records,
  settings,
  locationDate,
  commanderName,
  commanderRank,
  commanderRgPm,
  commanderTitle,
  drafterName = '',
  drafterRank = '',
  closingText,
}: ExtractPreviewProps) {
  const grouped = new Map<AlterationCategoryId, AlterationRecord[]>();
  for (const c of ALTERATION_CATEGORIES) grouped.set(c.id, []);

  const sorted = [...records].sort((a, b) => {
    if (a.year !== b.year) return a.year - b.year;
    if (a.month !== b.month) return a.month - b.month;
    return a.publicationDate.localeCompare(b.publicationDate);
  });
  for (const r of sorted) {
    const arr = grouped.get(r.category) || [];
    arr.push(r);
    grouped.set(r.category, arr);
  }

  const primaryIds = new Set<AlterationCategoryId>(['elogio', 'punicao']);
  const bannerCategories = ALTERATION_CATEGORIES.filter(
    (c) => primaryIds.has(c.id) || (grouped.get(c.id)?.length ?? 0) > 0
  );
  const emptyInlineCategories = ALTERATION_CATEGORIES.filter(
    (c) => !primaryIds.has(c.id) && (grouped.get(c.id)?.length ?? 0) === 0
  );

  const incStr = `${militar.inclusionDate || 'Não informado'}${
    militar.inclusionBulletin ? `. ${militar.inclusionBulletin}` : ''
  }`;

  return (
    <div className="print-only-container bg-white border border-slate-300 rounded-lg p-4 sm:p-8 max-w-[840px] mx-auto text-black shadow-sm">
      {/* Moldura oficial da folha */}
      <div className="pmmt-extract-frame relative border border-black p-5 sm:p-7 overflow-hidden bg-white">
        {/* Marca d'água diagonal */}
        <div
          aria-hidden="true"
          className="pointer-events-none select-none absolute inset-0 flex items-center justify-center overflow-hidden"
        >
          <span className="text-[44px] sm:text-[64px] font-serif tracking-widest text-neutral-300/60 -rotate-45 whitespace-nowrap uppercase">
            POLÍCIA MILITAR
          </span>
        </div>

        <div className="relative z-10">
          {/* Caixa do Cabeçalho Institucional com Brasões */}
          <div className="border border-black px-3 py-2.5 flex items-center justify-between gap-3">
            <img
              src="/assets/crests/brasao_pmmt.jpg"
              alt="Brasão PMMT"
              className="w-12 h-14 sm:w-14 sm:h-16 object-contain shrink-0"
            />
            <div className="text-center font-sans leading-snug">
              <p className="text-[11px] sm:text-[13px] font-bold uppercase text-black">
                {settings.institutionHeaderLine1}
              </p>
              <p className="text-[11px] sm:text-[13px] font-bold uppercase text-black">
                {settings.institutionHeaderLine2}
              </p>
              <p className="text-[11px] sm:text-[13px] font-bold uppercase text-black">
                {settings.institutionHeaderLine3}
              </p>
              <p className="text-[11px] sm:text-[13px] font-bold uppercase text-black">
                {settings.institutionHeaderLine4}
              </p>
            </div>
            <img
              src="/assets/crests/brasao_mt.jpg"
              alt="Brasão do Estado de Mato Grosso"
              className="w-12 h-14 sm:w-14 sm:h-16 object-contain shrink-0"
            />
          </div>

          {/* Faixa Sombreada do Título */}
          <div className="mt-1.5 border border-black bg-[#E2E4E7] py-1.5 text-center">
            <h2 className="font-sans text-sm sm:text-base font-bold italic underline tracking-wide text-black">
              EXTRATO DE ALTERAÇÕES
            </h2>
          </div>

          {/* Bloco de Identificação Funcional */}
          <div className="mt-4 mb-5 space-y-1.5 text-[13px] leading-snug" style={{ fontFamily: '"Times New Roman", Georgia, serif' }}>
            <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
              <p>
                <span className="font-bold underline">NOME</span>
                <span> - {militar.fullName.toUpperCase()} - </span>
                <span className="font-bold">{militar.rank.toUpperCase()}</span>
              </p>
              <p>
                <span className="font-bold underline">RG PM</span>
                <span> - </span>
                <span className="tabular-nums">{militar.rgPm}</span>
              </p>
            </div>

            <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
              <p>
                <span className="font-bold underline">INCLUSÃO</span>
                <span> - {incStr}</span>
              </p>
              <p>
                <span className="font-bold underline">UPM</span>
                <span> - {militar.upm || 'Não informado'}</span>
              </p>
            </div>

            <p>
              <span className="font-bold underline">CLASSIFICAÇÃO DE COMPORTAMENTO</span>
              <span> - {formatBehaviorSentence(militar.behavior)}</span>
            </p>
          </div>

          {/* Seções Principais (ELOGIO, PUNIÇÕES DISCIPLINARES e categorias com registros) */}
          <div className="space-y-4" style={{ fontFamily: '"Times New Roman", Georgia, serif' }}>
            {bannerCategories.map((cat) => {
              const catRecords = grouped.get(cat.id) ?? [];

              const yearsMap = new Map<number, AlterationRecord[]>();
              for (const rec of catRecords) {
                if (!yearsMap.has(rec.year)) yearsMap.set(rec.year, []);
                yearsMap.get(rec.year)!.push(rec);
              }

              return (
                <section key={cat.id}>
                  <div className="border-t-2 border-b border-black py-1 text-center font-sans mb-2.5">
                    <h3 className="text-[13px] font-bold underline uppercase tracking-wide">
                      {cat.sectionTitle}
                    </h3>
                  </div>

                  {catRecords.length === 0 ? (
                    <p className="text-[13px] py-1">Sem alteração.</p>
                  ) : (
                    <div className="space-y-3">
                      {Array.from(yearsMap.entries()).map(([year, yearRecs]) => (
                        <div key={year} className="space-y-2">
                          <p className="text-[13px] font-bold tabular-nums">ANO {year}</p>
                          {yearRecs.map((rec) => {
                            const { prefix, bodyParagraphs } = formatRecordParts(rec);
                            const paras = bodyParagraphs.length > 0 ? bodyParagraphs : [''];
                            return (
                              <div key={rec.id} className="space-y-1.5">
                                {paras.map((para, pIdx) => (
                                  <p
                                    key={pIdx}
                                    className="text-[13px] leading-relaxed text-justify hyphens-none"
                                  >
                                    {pIdx === 0 && prefix && (
                                      <strong className="font-bold">{prefix}</strong>
                                    )}
                                    {para}
                                  </p>
                                ))}
                              </div>
                            );
                          })}
                        </div>
                      ))}
                    </div>
                  )}
                </section>
              );
            })}
          </div>

          {/* Demais categorias sem alteração em formato compacto */}
          {emptyInlineCategories.length > 0 && (
            <div
              className="mt-5 pt-2.5 border-t border-black space-y-1 text-[12.5px] leading-snug"
              style={{ fontFamily: '"Times New Roman", Georgia, serif' }}
            >
              {emptyInlineCategories.map((cat) => (
                <p key={cat.id}>
                  <strong className="font-bold underline">{cat.sectionTitle}</strong>
                  <span> – Sem alteração.</span>
                </p>
              ))}
            </div>
          )}

          {/* Encerramento e Assinatura */}
          <div
            className="mt-5 pt-3.5 border-t border-black space-y-5 text-[13px] text-black"
            style={{ fontFamily: '"Times New Roman", Georgia, serif' }}
          >
            {(normalizeParagraphs(closingText).length > 0
              ? normalizeParagraphs(closingText)
              : [closingText]
            ).map((para, idx) => {
              const drafterDisplay = [drafterRank, drafterName].filter(Boolean).join(' ').trim();
              const runs = splitClosingTextRuns(para, drafterDisplay);
              return (
                <p
                  key={idx}
                  className={`leading-relaxed text-justify ${idx === 0 ? 'indent-9' : ''}`}
                >
                  {runs.map((run, rIdx) =>
                    run.bold ? (
                      <strong key={rIdx} className="font-bold">
                        {run.text}
                      </strong>
                    ) : run.italicUnderline ? (
                      <span key={rIdx} className="italic underline">
                        {run.text}
                      </span>
                    ) : (
                      <React.Fragment key={rIdx}>{run.text}</React.Fragment>
                    )
                  )}
                </p>
              );
            })}
            <p className="text-right">
              {settings.unitLocation}, {locationDate}.
            </p>

            <div className="pt-6 text-center space-y-0.5">
              <p className="italic underline text-[12.5px]">(Assinado Eletronicamente)</p>
              <p className="font-bold">
                {commanderName} - {commanderRank} - RG PM {commanderRgPm}
              </p>
              <p>{commanderTitle}</p>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
