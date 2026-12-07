export interface ClosingTextParams {
  commanderRank: string;
  commanderName: string;
  commanderRgPm: string;
  commanderTitle: string;
  drafterRank: string;
  drafterName: string;
  drafterRgPm: string;
  drafterTitle: string;
}

export const LEGACY_DEFAULT_CLOSING_TEMPLATE =
  'E por ser verdade e sob as penas da Lei, firmo o presente, que vai assinado por mim e pelo [POSTO_COMANDANTE] [NOME_COMANDANTE], RG PM [RG_COMANDANTE] – [CARGO_COMANDANTE] (Assinado Eletronicamente), o qual verificou as informações acima contidas e digitou-as.';

export const DEFAULT_CLOSING_TEMPLATE =
  'E por ser verdade e sob as penas da Lei, firmo o presente, que vai assinado por mim e pelo [POSTO_RESPONSAVEL] [NOME_RESPONSAVEL], RG PM [RG_RESPONSAVEL] – [CARGO_RESPONSAVEL] (Assinado Eletronicamente), o qual verificou as informações acima contidas e digitou-as.';

export function buildClosingText(template: string, params: ClosingTextParams): string {
  const clean = (v: string) => (v || '').trim();
  const cmdRank = clean(params.commanderRank);
  const cmdName = clean(params.commanderName);
  const cmdRg = clean(params.commanderRgPm);
  const cmdTitle = clean(params.commanderTitle);
  const dRank = clean(params.drafterRank);
  const dName = clean(params.drafterName);
  const dRg = clean(params.drafterRgPm);
  const dTitle = clean(params.drafterTitle);

  let out = template || DEFAULT_CLOSING_TEMPLATE;

  out = out
    .replaceAll('[POSTO_COMANDANTE]', cmdRank)
    .replaceAll('[NOME_COMANDANTE]', cmdName)
    .replaceAll('[RG_COMANDANTE]', cmdRg)
    .replaceAll('[CARGO_COMANDANTE]', cmdTitle);

  out = out
    .replaceAll('[POSTO_RESPONSAVEL]', dRank)
    .replaceAll('[NOME_RESPONSAVEL]', dName);

  if (dRg) {
    out = out.replaceAll('[RG_RESPONSAVEL]', dRg);
  } else {
    out = out
      .replace(/,\s*RG\s*PM\s*\[RG_RESPONSAVEL\]/gi, '')
      .replace(/RG\s*PM\s*\[RG_RESPONSAVEL\]/gi, '')
      .replaceAll('[RG_RESPONSAVEL]', '');
  }

  if (dTitle) {
    out = out.replaceAll('[CARGO_RESPONSAVEL]', dTitle);
  } else {
    out = out
      .replace(/\s*[–—-]\s*\[CARGO_RESPONSAVEL\]/g, '')
      .replaceAll('[CARGO_RESPONSAVEL]', '');
  }

  return out
    .replace(/[ \t]{2,}/g, ' ')
    .replace(/\s+([,.;:])/g, '$1')
    .trim();
}

export interface ClosingTextRun {
  text: string;
  bold?: boolean;
  italicUnderline?: boolean;
}

export function splitClosingTextRuns(para: string, drafterDisplay: string): ClosingTextRun[] {
  const tokens: Array<{ value: string; bold?: boolean; italicUnderline?: boolean }> = [];
  const cleanDrafter = (drafterDisplay || '').trim();
  if (cleanDrafter) {
    tokens.push({ value: cleanDrafter, bold: true });
  }
  tokens.push({ value: '(Assinado Eletronicamente)', italicUnderline: true });

  const runs: ClosingTextRun[] = [];
  let cursor = 0;

  while (cursor < para.length) {
    let bestIdx = -1;
    let bestToken: (typeof tokens)[number] | null = null;

    for (const tok of tokens) {
      const idx =
        tok.italicUnderline
          ? para.toLowerCase().indexOf(tok.value.toLowerCase(), cursor)
          : para.indexOf(tok.value, cursor);
      if (idx !== -1 && (bestIdx === -1 || idx < bestIdx)) {
        bestIdx = idx;
        bestToken = tok;
      }
    }

    if (bestIdx === -1 || !bestToken) {
      runs.push({ text: para.slice(cursor) });
      break;
    }

    if (bestIdx > cursor) {
      runs.push({ text: para.slice(cursor, bestIdx) });
    }

    runs.push({
      text: para.slice(bestIdx, bestIdx + bestToken.value.length),
      bold: bestToken.bold,
      italicUnderline: bestToken.italicUnderline,
    });
    cursor = bestIdx + bestToken.value.length;
  }

  return runs.filter((r) => r.text.length > 0);
}
