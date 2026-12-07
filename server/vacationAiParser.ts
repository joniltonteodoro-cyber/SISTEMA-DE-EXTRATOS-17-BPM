import fs from 'node:fs/promises';
import { GoogleGenAI, Type } from '@google/genai';
import mammoth from 'mammoth';
import WordExtractor from 'word-extractor';
import type { LicensePremiumEnjoyment } from '../src/types/pmmt.ts';

function getAiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error('Chave GEMINI_API_KEY não configurada no ambiente do servidor.');
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

export type VacationDocScope =
  | 'lp_ferias_base'
  | 'folha_ferias'
  | 'folha_licenca_premio'
  | 'folha_averbacao'
  | 'folha_ferias_lp_auto';

export interface ParsedVacationItem {
  periodStart: string;
  periodEnd: string;
  situation: string;
  bulletinNumber: string;
  startDate: string;
  daysTotal: number;
  daysEnjoyed: number;
  notes: string;
  needsReview: boolean;
}

export interface ParsedQuinquenioItem {
  periodStart: string;
  periodEnd: string;
  concessionBulletin: string;
  grantedDays: number;
  enjoyments: LicensePremiumEnjoyment[];
  notes: string;
  needsReview: boolean;
}

export interface ParsedAverbacaoItem {
  description: string;
  origin: string;
  years: number;
  months: number;
  days: number;
  bulletinNumber: string;
  notes: string;
}

export interface ParsedVacationLpResult {
  detectedName: string;
  detectedRgPm: string;
  detectedMatricula: string;
  detectedRank: string;
  detectedInclusionDate: string;
  detectedUpm: string;
  tercoNote: string;
  vacations: ParsedVacationItem[];
  quinquenios: ParsedQuinquenioItem[];
  averbacoes: ParsedAverbacaoItem[];
  extractedText: string;
  hasDoubtOrIncompleteOcr: boolean;
  aiNotes: string;
}

function cleanDetectedRgPm(raw: string): string {
  return String(raw || '')
    .replace(/\b(RG|PM|MT|N[º°]?)\b[:.\-\s]*/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function cleanMatricula(raw: string): string {
  return String(raw || '')
    .replace(/\b(MATR[IÍ]CULA|FUNCIONAL|N[º°]?)\b[:.\-\s]*/gi, '')
    .replace(/\s+/g, '')
    .trim();
}

function canonicalizeRank(raw: string): string {
  const val = String(raw || '').trim();
  if (!val) return '';
  const norm = val
    .toUpperCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, ' ');

  if (/\bTENENTE\s*CORONEL\b|\bTEN\s*CEL\b|\bTC\s*PM\b/.test(norm)) return 'Ten Cel PM';
  if (/\bCORONEL\b|\bCEL\b/.test(norm)) return 'Cel PM';
  if (/\bMAJOR\b|\bMAJ\b/.test(norm)) return 'Maj PM';
  if (/\bCAPITAO\b|\bCAP\b/.test(norm)) return 'Cap PM';
  if (/\b1[º°O]?\s*(TENENTE|TEN)\b/.test(norm)) return '1º Ten PM';
  if (/\b2[º°O]?\s*(TENENTE|TEN)\b/.test(norm)) return '2º Ten PM';
  if (/\bASPIRANTE\b|\bASP\s*OF\b/.test(norm)) return 'Asp Of PM';
  if (/\bSUBTENENTE\b|\bSUB\s*TEN\b|\bST\s*PM\b/.test(norm)) return 'Subten PM';
  if (/\b1[º°O]?\s*(SARGENTO|SGT)\b/.test(norm)) return '1º Sgt PM';
  if (/\b2[º°O]?\s*(SARGENTO|SGT)\b/.test(norm)) return '2º Sgt PM';
  if (/\b3[º°O]?\s*(SARGENTO|SGT)\b/.test(norm)) return '3º Sgt PM';
  if (/\bCABO\b|\bCB\b/.test(norm)) return 'Cb PM';
  if (/\bSOLDADO\b|\bSD\b/.test(norm)) return 'Sd PM';
  return val;
}

function normalizeVacationSituation(raw: string): string {
  const norm = String(raw || '')
    .trim()
    .toUpperCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');

  if (!norm || norm.includes('NADA CONSTA') || norm === '-') return 'NADA_CONSTA';
  if (norm.includes('NAO GOZADA') || norm.includes('PENDENTE') || norm.includes('A GOZAR') || norm.includes('NAO FRUIDA')) {
    return 'PENDENTE';
  }
  if (norm.includes('PARCIAL')) return 'PARCIAL';
  if (norm.includes('INTERROMP')) return 'INTERROMPIDA';
  if (norm.includes('GOZADA') || norm.includes('FRUIDA') || norm.includes('CONCEDIDA E GOZADA')) {
    return 'GOZADA';
  }
  return raw.trim() || 'NADA_CONSTA';
}

function normalizeDateString(raw: string): string {
  const s = String(raw || '').trim();
  if (!s) return '';
  if (/^nada\s*consta$/i.test(s)) return 'Nada Consta';
  const m = s.match(/^(\d{1,2})[./-](\d{1,2})[./-](\d{2,4})$/);
  if (m) {
    const dd = m[1].padStart(2, '0');
    const mm = m[2].padStart(2, '0');
    let yy = m[3];
    if (yy.length === 2) yy = Number(yy) >= 50 ? `19${yy}` : `20${yy}`;
    return `${dd}/${mm}/${yy}`;
  }
  return s;
}

const SYSTEM_INSTRUCTION = `Você é um especialista sênior em gestão funcional de pessoal da Polícia Militar de Mato Grosso (PMMT), especializado na leitura e extração estruturada (incluindo OCR de PDFs digitalizados e imagens) de:
1. Extratos de Férias e Licença Prêmio já emitidos anteriormente (para usar como BASE permanente do militar);
2. Folhas de Férias / Planilhas de Férias Regulamentares (resumos tabulares do SGPM ou planilhas de controle);
3. Folhas de Licença Prêmio / Controle de Qüinqüênios (concessões e gozos fracionados);
4. Folhas ou Certidões de Averbação de Tempo de Serviço.

IMPORTANTE:
- NÃO precisamos do texto longo integral das publicações em boletim! Precisamos SOMENTE das informações resumidas constantes nas planilhas/folhas: períodos aquisitivos, situação, número e data do boletim (BI/BGE/BCG), data "A contar de", dias concedidos/gozados, e tempos averbados (anos, meses e dias).
- NUNCA invente períodos, boletins ou datas. Se algum campo da linha disser "Nada Consta", "SEM Nº BI", ou estiver em branco, preserve exatamente como consta ("Nada Consta" ou "SEM Nº BI" ou "").

DETALHES DE EXTRAÇÃO:
1. Identificação do Militar:
   - detectedName: Nome completo sem posto/graduação.
   - detectedRank: Posto/Graduação padronizado PMMT (ex: "Cb PM", "2º Sgt PM", "Sd PM", "3º Sgt PM", "1º Ten PM").
   - detectedRgPm: Apenas o número do RG PM (ex: "886.093").
   - detectedMatricula: Número da matrícula funcional (ex: "258936"), se constar.
   - detectedInclusionDate: Data de inclusão na PMMT no formato DD/MM/AAAA (ex: "01/11/2014").
   - detectedUpm: Unidade/pelotão/NPM, se constar.

2. Férias Regulamentares (vacations[]):
   Para cada período aquisitivo encontrado:
   - periodStart: Data inicial (ex: "01/11/2014").
   - periodEnd: Data final (ex: "31/10/2015").
   - situation: Use "GOZADA" se gozada; "NADA_CONSTA" se estiver escrito Nada Consta; "PENDENTE" se não gozada/pendente; "PARCIAL" se parcial; "INTERROMPIDA" se interrompida.
   - bulletinNumber: Identificação do BI/BCG/BGE com data (ex: "BI nº 1894 de 16/02/2018", "SEM Nº BI", "Nada Consta").
   - startDate: Data em "A CONTAR DE" (ex: "15/02/2018", ou "Nada Consta" / "").
   - daysTotal: Geralmente 30 (ou o total de dias do período).
   - daysEnjoyed: 30 se GOZADA integralmente, 0 se Nada Consta/PENDENTE, ou os dias efetivamente gozados se parcial.

3. Licença Prêmio (quinquenios[]):
   Para cada qüinqüênio encontrado:
   - periodStart: Início do qüinqüênio (formato DD/MM/AAAA se completo ou DD/MM/AA se abreviado, preferindo DD/MM/AAAA quando deduzível com segurança do contexto, ex: "01/11/2014").
   - periodEnd: Fim do qüinqüênio (ex: "31/10/2019").
   - concessionBulletin: Boletim que concedeu a licença prêmio (ex: "BI nº 2910 de 26/Abr/22" ou "BI nº 3645 de 21/07/2025"). Se não houver concessão ainda, deixe "".
   - grantedDays: Total de dias concedidos (padrão 90 dias = 3 meses por qüinqüênio concedido; 0 se ainda não concedido).
   - enjoyments: Lista de cada fração gozada dentro desse qüinqüênio:
     * days: Quantidade de dias gozados naquela fração (ex: 30, 15, 45, 90).
     * bulletin: Identificação do boletim de gozo (ex: "BI nº 2946 de 15/06/2022").
     * startDate: Data "A contar de" (ex: "12/07/2022").
     * customText: Somente se o texto original fugir do padrão "Gozou X dias pelo BI ... A contar de ...".

4. Averbações de Tempo de Serviço (averbacoes[]):
   Extraia SOMENTE se houver averbação real de tempo de serviço (Exército, Aeronáutica, Marinha, INSS, tempo público anterior, etc.).
   Se o documento disser "Não possui tempo averbado" ou "Nada consta" em Averbações, retorne array vazio [].
   Para cada averbação real:
   - description: Descrição resumida da averbação.
   - origin: Órgão/origem (ex: "Exército Brasileiro", "INSS", "Serviço Público Estadual").
   - years: Número inteiro de anos averbados.
   - months: Número inteiro de meses averbados.
   - days: Número inteiro de dias averbados.
   - bulletinNumber: BI/BGE/BCG que publicou a averbação, se constar.

5. Terço Constitucional (tercoNote):
   Se for um Extrato Antigo que traga uma observação na seção "03. TERÇO CONSTITUCIONAL DE FÉRIAS", extraia esse texto; caso contrário deixe "".`;

const RESPONSE_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    detectedName: { type: Type.STRING },
    detectedRgPm: { type: Type.STRING },
    detectedMatricula: { type: Type.STRING },
    detectedRank: { type: Type.STRING },
    detectedInclusionDate: { type: Type.STRING },
    detectedUpm: { type: Type.STRING },
    tercoNote: { type: Type.STRING },
    hasDoubtOrIncompleteOcr: { type: Type.BOOLEAN },
    aiNotes: { type: Type.STRING },
    vacations: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          periodStart: { type: Type.STRING },
          periodEnd: { type: Type.STRING },
          situation: { type: Type.STRING },
          bulletinNumber: { type: Type.STRING },
          startDate: { type: Type.STRING },
          daysTotal: { type: Type.INTEGER },
          daysEnjoyed: { type: Type.INTEGER },
          notes: { type: Type.STRING },
          needsReview: { type: Type.BOOLEAN },
        },
        required: ['periodStart', 'periodEnd', 'situation'],
      },
    },
    quinquenios: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          periodStart: { type: Type.STRING },
          periodEnd: { type: Type.STRING },
          concessionBulletin: { type: Type.STRING },
          grantedDays: { type: Type.INTEGER },
          notes: { type: Type.STRING },
          needsReview: { type: Type.BOOLEAN },
          enjoyments: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                days: { type: Type.INTEGER },
                bulletin: { type: Type.STRING },
                startDate: { type: Type.STRING },
                customText: { type: Type.STRING },
              },
              required: ['days', 'bulletin', 'startDate'],
            },
          },
        },
        required: ['periodStart', 'periodEnd'],
      },
    },
    averbacoes: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          description: { type: Type.STRING },
          origin: { type: Type.STRING },
          years: { type: Type.INTEGER },
          months: { type: Type.INTEGER },
          days: { type: Type.INTEGER },
          bulletinNumber: { type: Type.STRING },
          notes: { type: Type.STRING },
        },
        required: ['description', 'years', 'months', 'days'],
      },
    },
  },
  required: ['detectedName', 'vacations', 'quinquenios', 'averbacoes', 'hasDoubtOrIncompleteOcr'],
};

async function extractTextFromOfficeFile(
  filePath: string,
  mimeType: string,
  originalFilename: string
): Promise<string> {
  const lower = originalFilename.toLowerCase();
  if (lower.endsWith('.txt') || mimeType === 'text/plain') {
    return await fs.readFile(filePath, 'utf8');
  }
  if (
    lower.endsWith('.docx') ||
    mimeType === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
  ) {
    const buffer = await fs.readFile(filePath);
    const result = await mammoth.extractRawText({ buffer });
    return result.value || '';
  }
  if (lower.endsWith('.doc') || mimeType === 'application/msword') {
    const extractor = new WordExtractor();
    const doc = await extractor.extract(filePath);
    return doc.getBody() || '';
  }
  throw new Error('Formato de arquivo não suportado.');
}

async function callGeminiWithRetry<T>(fn: () => Promise<T>, maxRetries = 2): Promise<T> {
  let lastErr: unknown;
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      return await fn();
    } catch (err) {
      lastErr = err;
      const msg = err instanceof Error ? err.message.toUpperCase() : '';
      const isTransient =
        msg.includes('429') ||
        msg.includes('RESOURCE_EXHAUSTED') ||
        msg.includes('503') ||
        msg.includes('502') ||
        msg.includes('500') ||
        msg.includes('ECONNRESET') ||
        msg.includes('ETIMEDOUT') ||
        msg.includes('FETCH FAILED');

      if (!isTransient || attempt === maxRetries) break;
      await new Promise((r) => setTimeout(r, 1000 * Math.pow(2, attempt)));
    }
  }
  throw lastErr instanceof Error ? lastErr : new Error(String(lastErr || 'Erro na leitura por IA.'));
}

function stripJsonCodeFences(raw: string): string {
  const trimmed = raw.trim();
  if (trimmed.startsWith('```')) {
    return trimmed.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/i, '').trim();
  }
  return trimmed;
}

export async function analyzeVacationLpDocument(params: {
  filePath: string;
  mimeType: string;
  originalFilename: string;
  documentScope: VacationDocScope;
}): Promise<ParsedVacationLpResult> {
  const ai = getAiClient();
  const lower = params.originalFilename.toLowerCase();
  const isPdfOrImage =
    lower.endsWith('.pdf') ||
    lower.endsWith('.png') ||
    lower.endsWith('.jpg') ||
    lower.endsWith('.jpeg') ||
    lower.endsWith('.webp') ||
    params.mimeType === 'application/pdf' ||
    params.mimeType.startsWith('image/');

  const scopeHint =
    params.documentScope === 'lp_ferias_base'
      ? 'Este documento é um EXTRATO ANTIGO DE FÉRIAS E LICENÇA PRÊMIO usado como base. Extraia os dados do militar (incluindo matrícula e inclusão), toda a tabela de Férias, todos os Qüinqüênios e gozos de Licença Prêmio, nota do Terço Constitucional e eventuais Averbações.'
      : params.documentScope === 'folha_ferias'
        ? 'Este documento é uma FOLHA DE FÉRIAS. Extraia os dados do militar e todos os períodos aquisitivos de férias com situação, número do BI/boletim e data A contar de (sem textos longos).'
        : params.documentScope === 'folha_licenca_premio'
          ? 'Este documento é uma FOLHA DE LICENÇA PRÊMIO. Extraia os dados do militar, todos os qüinqüênios com BI de concessão, dias concedidos e cada gozo fracionado com dias, BI e data A contar de.'
          : params.documentScope === 'folha_averbacao'
            ? 'Este documento trata de AVERBAÇÃO DE TEMPO DE SERVIÇO. Extraia os dados do militar e o tempo averbado em anos, meses e dias, origem e boletim.'
            : 'Analise este documento identificando dados do militar e quaisquer registros de Férias, Licença Prêmio e Averbações presentes.';

  let contents: unknown;
  let preExtractedText = '';

  if (isPdfOrImage) {
    const fileBuffer = await fs.readFile(params.filePath);
    const resolvedMime =
      lower.endsWith('.pdf') || params.mimeType === 'application/pdf'
        ? 'application/pdf'
        : lower.endsWith('.png') || params.mimeType === 'image/png'
          ? 'image/png'
          : lower.endsWith('.webp') || params.mimeType === 'image/webp'
            ? 'image/webp'
            : 'image/jpeg';

    contents = {
      parts: [
        { inlineData: { mimeType: resolvedMime, data: fileBuffer.toString('base64') } },
        { text: `${scopeHint} (Arquivo: ${params.originalFilename}). Faça OCR se necessário e retorne os dados estruturados resumidos.` },
      ],
    };
  } else {
    preExtractedText = await extractTextFromOfficeFile(
      params.filePath,
      params.mimeType,
      params.originalFilename
    );
    if (!preExtractedText.trim()) {
      return {
        detectedName: '',
        detectedRgPm: '',
        detectedMatricula: '',
        detectedRank: '',
        detectedInclusionDate: '',
        detectedUpm: '',
        tercoNote: '',
        vacations: [],
        quinquenios: [],
        averbacoes: [],
        extractedText: '',
        hasDoubtOrIncompleteOcr: true,
        aiNotes: 'Arquivo sem texto legível extraído.',
      };
    }
    contents = `${scopeHint} (Arquivo: ${params.originalFilename}).\n\n--- CONTEÚDO ---\n${preExtractedText}`;
  }

  const response = await callGeminiWithRetry(() =>
    ai.models.generateContent({
      model: 'gemini-4-hydrogen',
      contents: contents as Parameters<typeof ai.models.generateContent>[0]['contents'],
      config: {
        systemInstruction: SYSTEM_INSTRUCTION,
        responseMimeType: 'application/json',
        responseSchema: RESPONSE_SCHEMA,
      },
    })
  );

  const rawJson = stripJsonCodeFences(response.text ?? '{}');
  let parsed: Partial<ParsedVacationLpResult> = {};
  try {
    parsed = JSON.parse(rawJson) as Partial<ParsedVacationLpResult>;
  } catch {
    throw new Error('A IA retornou uma resposta fora do formato esperado durante a leitura da folha.');
  }

  const vacations: ParsedVacationItem[] = Array.isArray(parsed.vacations)
    ? parsed.vacations
        .filter((v) => v?.periodStart || v?.periodEnd)
        .map((v) => {
          const situation = normalizeVacationSituation(String(v.situation || 'NADA_CONSTA'));
          const daysTotal = Number.isFinite(Number(v.daysTotal)) && Number(v.daysTotal) > 0 ? Number(v.daysTotal) : 30;
          let daysEnjoyed = Number.isFinite(Number(v.daysEnjoyed)) ? Number(v.daysEnjoyed) : 0;
          if (situation === 'GOZADA' && daysEnjoyed === 0) daysEnjoyed = daysTotal;
          if (situation === 'NADA_CONSTA' || situation === 'PENDENTE') daysEnjoyed = 0;

          return {
            periodStart: normalizeDateString(String(v.periodStart || '')),
            periodEnd: normalizeDateString(String(v.periodEnd || '')),
            situation,
            bulletinNumber: String(v.bulletinNumber || (situation === 'NADA_CONSTA' ? 'Nada Consta' : '')).trim(),
            startDate: normalizeDateString(String(v.startDate || (situation === 'NADA_CONSTA' ? 'Nada Consta' : ''))),
            daysTotal,
            daysEnjoyed,
            notes: String(v.notes || '').trim(),
            needsReview: Boolean(v.needsReview),
          };
        })
    : [];

  const quinquenios: ParsedQuinquenioItem[] = Array.isArray(parsed.quinquenios)
    ? parsed.quinquenios
        .filter((q) => q?.periodStart || q?.periodEnd)
        .map((q) => {
          const enjoyments: LicensePremiumEnjoyment[] = Array.isArray(q.enjoyments)
            ? q.enjoyments
                .filter((e) => (Number(e?.days) || 0) > 0 || Boolean(e?.bulletin) || Boolean(e?.customText))
                .map((e) => ({
                  days: Math.max(0, Number(e.days) || 0),
                  bulletin: String(e.bulletin || '').trim(),
                  startDate: normalizeDateString(String(e.startDate || '')),
                  customText: String(e.customText || '').trim() || undefined,
                }))
            : [];
          const concessionBulletin = String(q.concessionBulletin || '').trim();
          const grantedDays =
            Number.isFinite(Number(q.grantedDays)) && Number(q.grantedDays) >= 0
              ? Number(q.grantedDays)
              : concessionBulletin
                ? 90
                : 0;

          return {
            periodStart: normalizeDateString(String(q.periodStart || '')),
            periodEnd: normalizeDateString(String(q.periodEnd || '')),
            concessionBulletin,
            grantedDays: concessionBulletin && grantedDays === 0 ? 90 : grantedDays,
            enjoyments,
            notes: String(q.notes || '').trim(),
            needsReview: Boolean(q.needsReview),
          };
        })
    : [];

  const averbacoes: ParsedAverbacaoItem[] = Array.isArray(parsed.averbacoes)
    ? parsed.averbacoes
        .filter(
          (a) =>
            (Number(a?.years) || 0) > 0 ||
            (Number(a?.months) || 0) > 0 ||
            (Number(a?.days) || 0) > 0
        )
        .map((a) => ({
          description: String(a.description || a.origin || 'Tempo de Serviço Averbado').trim(),
          origin: String(a.origin || '').trim(),
          years: Math.max(0, Number(a.years) || 0),
          months: Math.max(0, Number(a.months) || 0),
          days: Math.max(0, Number(a.days) || 0),
          bulletinNumber: String(a.bulletinNumber || '').trim(),
          notes: String(a.notes || '').trim(),
        }))
    : [];

  const detectedName = String(parsed.detectedName || '').trim();
  const detectedRgPm = cleanDetectedRgPm(String(parsed.detectedRgPm || ''));
  const detectedMatricula = cleanMatricula(String(parsed.detectedMatricula || ''));
  const detectedRank = canonicalizeRank(String(parsed.detectedRank || ''));
  const detectedInclusionDate = normalizeDateString(String(parsed.detectedInclusionDate || ''));
  const detectedUpm = String(parsed.detectedUpm || '').trim();

  const summaryLines = [
    `${detectedRank} ${detectedName}${detectedRgPm ? ` — RG PM ${detectedRgPm}` : ''}${detectedMatricula ? ` · Mat. ${detectedMatricula}` : ''}`.trim(),
    `Férias lidas: ${vacations.length} período(s)`,
    `Licença Prêmio lida: ${quinquenios.length} qüinqüênio(s)`,
    `Averbações lidas: ${averbacoes.length}`,
  ];

  return {
    detectedName,
    detectedRgPm,
    detectedMatricula,
    detectedRank,
    detectedInclusionDate,
    detectedUpm,
    tercoNote: String(parsed.tercoNote || '').trim(),
    vacations,
    quinquenios,
    averbacoes,
    extractedText: preExtractedText || summaryLines.join('\n'),
    hasDoubtOrIncompleteOcr: Boolean(parsed.hasDoubtOrIncompleteOcr),
    aiNotes: String(parsed.aiNotes || '').trim(),
  };
}
