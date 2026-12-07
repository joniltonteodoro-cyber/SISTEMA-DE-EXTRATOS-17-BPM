import fs from 'node:fs/promises';
import { GoogleGenAI, Type } from '@google/genai';
import mammoth from 'mammoth';
import WordExtractor from 'word-extractor';
import type { AlterationCategoryId, ElogioScope, ProcedureStatus } from '../src/types/pmmt.ts';

function getAiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error(
      'Chave GEMINI_API_KEY não configurada no ambiente do servidor.'
    );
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

export interface ParsedAlterationItem {
  category: AlterationCategoryId;
  year: number;
  month: number;
  publicationDate: string;
  bulletinNumber: string;
  recordType: string;
  nature: string;
  sanction: string;
  procedureStatus: ProcedureStatus;
  elogioScope: ElogioScope;
  fullText: string;
  publicationSource: string;
  needsReview: boolean;
  reviewReason: string;
}

export interface ParsedSheetResult {
  detectedName: string;
  detectedRgPm: string;
  detectedRank: string;
  detectedInclusionDate: string;
  detectedBulletin: string;
  detectedUpm: string;
  detectedBehavior: string;
  extractedFullText: string;
  yearsWithNoAlterations: string[];
  records: ParsedAlterationItem[];
  hasDoubtOrIncompleteOcr: boolean;
  aiNotes: string;
}

const VALID_CATEGORIES = new Set<string>([
  'elogio',
  'punicao',
  'recompensa_bravura',
  'placa',
  'referencia_elogiosa',
  'medalha_tempo_servico',
  'mocao_aplauso',
  'mocao_louvor',
  'diploma_cidadao',
  'recompensa_rdpmmt',
  'sentenca',
  'conselho_desercao',
]);

const VALID_PROCEDURE_STATUS = new Set<string>([
  'elogio_oficial',
  'punicao_aplicada',
  'sindicancia',
  'investigacao',
  'absolvicao',
  'em_andamento',
  'outro',
]);

const VALID_ELOGIO_SCOPES = new Set<string>(['individual', 'coletivo', 'na']);

function cleanDetectedRgPm(raw: string): string {
  const cleaned = String(raw || '')
    .replace(/\b(RG|PM|MT|N[º°]?)\b[:.\-\s]*/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return cleaned;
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

function canonicalizeBehavior(raw: string): string {
  const val = String(raw || '').trim();
  if (!val) return '';
  const norm = val
    .toUpperCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');

  if (norm.includes('EXCEPCIONAL')) return 'Excepcional';
  if (norm.includes('OTIMO')) return 'Ótimo';
  if (norm.includes('INSUFICIENTE')) return 'Insuficiente';
  if (/\bMAU\b/.test(norm)) return 'Mau';
  if (/\bBOM\b/.test(norm)) return 'Bom';
  return '';
}

const SYSTEM_INSTRUCTION = `Você é um especialista sênior em análise documental militar da Polícia Militar do Estado de Mato Grosso (PMMT), responsável pela leitura integral (incluindo OCR de PDFs digitalizados e imagens) e extração estruturada de:
- Folhas de Alterações Individuais;
- Extratos de Alterações Antigos da PMMT (para uso como base cadastral permanente do militar);
- Novas Publicações / Boletins / Aditamentos (para atualização incremental).

SEU OBJETIVO PRINCIPAL:
Ler TODO o documento (todas as páginas, do cabeçalho até o encerramento) e extrair com fidelidade absoluta:
1. Os dados funcionais completos do policial militar para preenchimento automático da ficha:
   - detectedName: nome completo (sem posto/graduação e sem RG).
   - detectedRank: posto ou graduação padronizado da PMMT (ex: "2º Sgt PM", "3º Sgt PM", "1º Sgt PM", "Subten PM", "Cb PM", "Sd PM", "1º Ten PM", "2º Ten PM", "Cap PM", "Maj PM", "Ten Cel PM", "Cel PM", "Asp Of PM").
   - detectedRgPm: apenas o número do RG PM (ex: "884.165", sem repetir as letras "RG PM").
   - detectedInclusionDate: data de inclusão na PMMT conforme o cabeçalho/texto (ex: "03/06/2013" ou "10 de agosto de 2009").
   - detectedBulletin: BGE/BCG/BI de inclusão (ex: "BCG nº 015/2009" ou "BGE nº 102").
   - detectedUpm: Unidade Policial Militar atual ou indicada no documento (ex: "17º BPM / NPM Salto do Céu" ou "17º BPM").
   - detectedBehavior: classificação de comportamento ("Excepcional", "Ótimo", "Bom", "Insuficiente" ou "Mau"). Se constar "Encontra-se no Comportamento 'Bom'", retorne "Bom".

2. Todos os registros de alterações encontrados no documento, na lista "records", sem omitir nenhum fato relevante:
   - Categorias válidas:
     * elogio (use elogioScope: "individual" ou "coletivo")
     * punicao (Punições Disciplinares, sindicâncias, investigações ou procedimentos disciplinares)
     * recompensa_bravura (Recompensa prevista no art. 65 da promoção por bravura)
     * placa (Placas)
     * referencia_elogiosa (Referência elogiosa)
     * medalha_tempo_servico (Medalha de tempo de serviço)
     * mocao_aplauso (Moção de aplauso)
     * mocao_louvor (Moção de louvor)
     * diploma_cidadao (Diploma de cidadão)
     * recompensa_rdpmmt (Recompensa prevista no RDPMMT e art. 267 do Estatuto da PMMT)
     * sentenca (Sentença condenatória ou absolutória)
     * conselho_desercao (Conselho de disciplina e processo de deserção)

LEITURA DE EXTRATOS DE ALTERAÇÕES ANTIGOS:
- Em Extratos de Alterações já emitidos anteriormente, as publicações costumam vir separadas por blocos de categoria ("ELOGIO", "PUNIÇÕES DISCIPLINARES", "REFERÊNCIA ELOGIOSA", etc.) e agrupadas por "ANO XXXX".
- Cada item geralmente começa com "MÊS/ANO:" (ex: "MAIO/2018:") ou com "PELO MESMO BCG/BGE/BI:" (quando referencia o mesmo boletim do item imediatamente anterior no mesmo ano).
- Extraia CADA publicação individualmente como um item em records[], preservando o ano do cabeçalho "ANO XXXX" correspondente, o mês e o número do boletim (herdando o número do boletim do item anterior caso apareça "PELO MESMO").
- Se uma seção estiver explicitamente marcada como "Sem alteração.", NÃO crie item fictício em records[]; apenas registre em yearsWithNoAlterations quando houver anos explícitos sem alteração.

REGRAS CRÍTICAS E OBRIGATÓRIAS:
1. NUNCA inventar informações, datas, números de boletins, elogios, punições ou fatos. Se não constar no documento, deixe o campo vazio "".
2. NUNCA resumir, parafrasear, abreviar ou editar o conteúdo de elogios, punições, referências, sentenças ou demais alterações. O campo fullText DEVE reproduzir integralmente o texto original palavra por palavra (incluindo publicação/BCG/BGE de referência).
3. Ao transcrever fullText de PDF/imagem, UNA as linhas quebradas pela margem da página em parágrafos contínuos (sem inserir quebras de linha artificiais no meio das frases), usando linha em branco (\\n\\n) apenas quando houver separação real de parágrafos.
4. Em documentos extensos (muitas páginas), priorize extrair 100% dos registros completos em records[].fullText e todos os campos cadastrais; em extractedFullText informe o cabeçalho lido e um índice/transcrição limpa sem comprometer a completude de records.
5. NUNCA confunda sindicância, investigação preliminar, IPM, procedimento em andamento ou decisão absolutória com punição disciplinar efetivamente aplicada. Use procedureStatus corretamente:
   - "elogio_oficial" para elogios e recompensas elogiosas;
   - "punicao_aplicada" apenas quando houver sanção disciplinar aplicada (advertência, repreensão, detenção, prisão, etc.);
   - "sindicancia", "investigacao", "absolvicao" ou "em_andamento" nos demais casos.
6. Identifique corretamente anos e períodos em que constar explicitamente "Sem alteração", "Sem alterações", "Nada consta" ou expressões equivalentes, listando os anos em yearsWithNoAlterations (ex: ["2014", "2015", "2016"]). NÃO interprete página ilegível como "Sem alteração" — nesses casos, marque hasDoubtOrIncompleteOcr: true e explique em aiNotes.
7. Preserve a ordem cronológica (year numérico como 2023, month de 1 a 12, publicationDate no formato DD/MM/AAAA quando constar, e bulletinNumber com a identificação exata do boletim como "BCG nº 045/2022" ou "BGE nº 102/2023" em TODOS os elogios, punições e demais registros).
8. Caso haja trecho borrado, OCR incompleto ou dúvida sobre a qual militar pertence, marque needsReview: true e descreva em reviewReason.`;

const RESPONSE_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    detectedName: { type: Type.STRING, description: 'Nome completo do militar conforme o documento.' },
    detectedRgPm: { type: Type.STRING, description: 'Número do RG PM do militar (apenas número/formatação, sem o texto RG PM).' },
    detectedRank: { type: Type.STRING, description: 'Posto ou graduação do militar.' },
    detectedInclusionDate: { type: Type.STRING, description: 'Data de inclusão na PMMT, se constar.' },
    detectedBulletin: { type: Type.STRING, description: 'Número do BGE/BCG de inclusão, se constar.' },
    detectedUpm: { type: Type.STRING, description: 'Unidade Policial Militar (UPM), se constar.' },
    detectedBehavior: { type: Type.STRING, description: 'Classificação de comportamento (Excepcional, Ótimo, Bom, Insuficiente ou Mau), se constar.' },
    extractedFullText: { type: Type.STRING, description: 'Cabeçalho e transcrição legível do documento.' },
    yearsWithNoAlterations: {
      type: Type.ARRAY,
      items: { type: Type.STRING },
      description: 'Lista de anos em que o documento informa explicitamente Sem alteração / Sem alterações.',
    },
    hasDoubtOrIncompleteOcr: {
      type: Type.BOOLEAN,
      description: 'Verdadeiro se houver ilegibilidade, OCR incompleto, dados conflitantes ou dúvida de identidade.',
    },
    aiNotes: {
      type: Type.STRING,
      description: 'Observações técnicas da análise documental e eventuais alertas para conferência humana.',
    },
    records: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          category: {
            type: Type.STRING,
            description:
              'Uma das categorias: elogio, punicao, recompensa_bravura, placa, referencia_elogiosa, medalha_tempo_servico, mocao_aplauso, mocao_louvor, diploma_cidadao, recompensa_rdpmmt, sentenca, conselho_desercao',
          },
          year: { type: Type.INTEGER, description: 'Ano da publicação (ex: 2023).' },
          month: { type: Type.INTEGER, description: 'Mês da publicação de 1 a 12.' },
          publicationDate: { type: Type.STRING, description: 'Data completa da publicação conforme documento.' },
          bulletinNumber: { type: Type.STRING, description: 'Número e identificação do boletim (BGE, BCG, BI).' },
          recordType: { type: Type.STRING, description: 'Tipo do registro ou procedimento (ex: Elogio Individual, Repreensão, Sindicância).' },
          nature: { type: Type.STRING, description: 'Natureza da transgressão ou motivo, quando constar.' },
          sanction: { type: Type.STRING, description: 'Sanção aplicada, apenas quando constar punição aplicada.' },
          procedureStatus: {
            type: Type.STRING,
            description: 'elogio_oficial, punicao_aplicada, sindicancia, investigacao, absolvicao, em_andamento ou outro',
          },
          elogioScope: {
            type: Type.STRING,
            description: 'individual, coletivo ou na',
          },
          fullText: {
            type: Type.STRING,
            description: 'Texto integral exato extraído do documento, sem resumos ou edições.',
          },
          publicationSource: {
            type: Type.STRING,
            description: 'Identificação completa da publicação de origem.',
          },
          needsReview: {
            type: Type.BOOLEAN,
            description: 'Verdadeiro se houver dúvida de leitura, classificação ou pertencimento ao militar.',
          },
          reviewReason: {
            type: Type.STRING,
            description: 'Motivo pelo qual o registro necessita conferência humana.',
          },
        },
        required: ['category', 'year', 'month', 'fullText'],
      },
    },
  },
  required: ['detectedName', 'detectedRgPm', 'records', 'yearsWithNoAlterations', 'hasDoubtOrIncompleteOcr'],
};

async function extractTextFromOfficeFile(filePath: string, mimeType: string, originalFilename: string): Promise<string> {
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

  throw new Error('Formato de arquivo Office/texto não suportado.');
}

function formatGeminiError(err: unknown): Error {
  const raw = err instanceof Error ? err.message : String(err || 'Erro desconhecido na leitura por IA.');
  const upper = raw.toUpperCase();

  if (upper.includes('PERMISSION_DENIED') || upper.includes('API_KEY_INVALID') || upper.includes('403')) {
    return new Error(
      'A chave da API Gemini configurada no ambiente do servidor foi recusada (403/API inválida). Verifique Settings > Secrets.'
    );
  }
  if (upper.includes('RESOURCE_EXHAUSTED') || upper.includes('429')) {
    return new Error(
      'Limite temporário de requisições da API Gemini atingido (429). Aguarde alguns instantes e tente reprocessar o documento.'
    );
  }
  if (upper.includes('NOT_FOUND') || upper.includes('404')) {
    return new Error('Modelo de leitura documental não disponível no endpoint configurado.');
  }
  return new Error(raw);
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

      if (!isTransient || attempt === maxRetries) {
        break;
      }
      const delayMs = 1000 * Math.pow(2, attempt);
      await new Promise((resolve) => setTimeout(resolve, delayMs));
    }
  }
  throw formatGeminiError(lastErr);
}

function stripJsonCodeFences(raw: string): string {
  const trimmed = raw.trim();
  if (trimmed.startsWith('```')) {
    return trimmed
      .replace(/^```(?:json)?\s*/i, '')
      .replace(/\s*```$/i, '')
      .trim();
  }
  return trimmed;
}

function extractBulletinFromText(text: string): string {
  if (!text) return '';
  const match = text.match(
    /\b((?:BCG|BGE|BG|BI|BOLETIM\s+(?:DO\s+COMANDO\s+)?GERAL|BOLETIM\s+INTERNO|B\.?C\.?G\.?|B\.?G\.?E\.?)\s*(?:N[º°o.]*|N\.?)?\s*\d{1,5}(?:\s*[-/]\s*\d{2,4})?)/i
  );
  return match ? match[1].replace(/\s+/g, ' ').trim() : '';
}

const PT_MONTHS_MAP: Record<string, number> = {
  janeiro: 1,
  fevereiro: 2,
  marco: 3,
  março: 3,
  abril: 4,
  maio: 5,
  junho: 6,
  julho: 7,
  agosto: 8,
  setembro: 9,
  outubro: 10,
  novembro: 11,
  dezembro: 12,
};

function extractDateFromText(text: string): { dateStr: string; day?: number; month?: number; year?: number } {
  if (!text) return { dateStr: '' };
  const slashMatch = text.match(/\b(\d{1,2})[./-](\d{1,2})[./-](\d{4})\b/);
  if (slashMatch) {
    const d = Number(slashMatch[1]);
    const m = Number(slashMatch[2]);
    const y = Number(slashMatch[3]);
    if (m >= 1 && m <= 12 && y > 1900) {
      return {
        dateStr: `${String(d).padStart(2, '0')}/${String(m).padStart(2, '0')}/${y}`,
        day: d,
        month: m,
        year: y,
      };
    }
  }
  const extMatch = text.match(
    /\b(\d{1,2})\s+de\s+(janeiro|fevereiro|mar[çc]o|abril|maio|junho|julho|agosto|setembro|outubro|novembro|dezembro)\s+de\s+(\d{4})\b/i
  );
  if (extMatch) {
    const d = Number(extMatch[1]);
    const m = PT_MONTHS_MAP[extMatch[2].toLowerCase()];
    const y = Number(extMatch[3]);
    if (m && y > 1900) {
      return {
        dateStr: `${String(d).padStart(2, '0')}/${String(m).padStart(2, '0')}/${y}`,
        day: d,
        month: m,
        year: y,
      };
    }
  }
  return { dateStr: '' };
}

function unwrapExtractedBodyText(raw: string): string {
  return String(raw || '')
    .replace(/\r\n?/g, '\n')
    .split(/\n\s*\n+/)
    .map((para) => para.replace(/\s+/g, ' ').trim())
    .filter(Boolean)
    .join('\n\n');
}

export async function analyzeAlterationDocument(params: {
  filePath: string;
  mimeType: string;
  originalFilename: string;
  documentType?: 'extrato_base' | 'folha_alteracao' | 'nova_publicacao';
}): Promise<ParsedSheetResult> {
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

  const modeHint =
    params.documentType === 'extrato_base'
      ? 'Este documento é um EXTRATO DE ALTERAÇÕES ANTIGO enviado para servir como BASE cadastral completa do militar. Extraia TODOS os dados funcionais do cabeçalho e TODAS as publicações listadas em todas as categorias e anos (ex: ELOGIO, PUNIÇÕES DISCIPLINARES, ANO XXXX).'
      : params.documentType === 'nova_publicacao'
        ? 'Este documento contém NOVA(S) PUBLICAÇÃO(ÕES) ou folha recente para atualização incremental da ficha do militar. Extraia a identificação do militar e todas as publicações com data e BCG/BGE.'
        : 'Analise integralmente esta Folha de Alterações Individual ou Extrato da PMMT.';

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
        {
          inlineData: {
            mimeType: resolvedMime,
            data: fileBuffer.toString('base64'),
          },
        },
        {
          text: `${modeHint} (arquivo: ${params.originalFilename}). Faça OCR completo se for imagem ou PDF digitalizado, extraia TODOS os dados cadastrais do militar (nome, posto/graduação, RG PM, data de inclusão, BCG/BGE de inclusão, UPM e comportamento), extraia TODOS os registros de alterações preservando o texto integral sem resumir e sem quebras de linha no meio das frases, e identifique todos os anos/períodos sem alteração.`,
        },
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
        detectedRank: '',
        detectedInclusionDate: '',
        detectedBulletin: '',
        detectedUpm: '',
        detectedBehavior: '',
        extractedFullText: '',
        yearsWithNoAlterations: [],
        records: [],
        hasDoubtOrIncompleteOcr: true,
        aiNotes: 'Arquivo sem texto legível extraído. Se for documento digitalizado em PDF ou imagem, envie no formato PDF/JPG/PNG para leitura por OCR.',
      };
    }

    contents = `${modeHint} (arquivo: ${params.originalFilename}). Extraia todos os dados cadastrais do militar, todos os registros preservando o texto integral sem resumir, e os anos sem alteração.\n\n--- CONTEÚDO DO DOCUMENTO ---\n${preExtractedText}`;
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
  let parsed: Partial<ParsedSheetResult> = {};
  try {
    parsed = JSON.parse(rawJson) as Partial<ParsedSheetResult>;
  } catch {
    throw new Error('A IA retornou uma resposta fora do formato esperado durante a leitura do documento.');
  }

  const safeRecords: ParsedAlterationItem[] = Array.isArray(parsed.records)
    ? parsed.records
        .filter((r) => Boolean(String(r?.fullText || '').trim()))
        .map((r) => {
          const category = VALID_CATEGORIES.has(r.category)
            ? (r.category as AlterationCategoryId)
            : 'referencia_elogiosa';
          const procedureStatus = VALID_PROCEDURE_STATUS.has(r.procedureStatus)
            ? (r.procedureStatus as ProcedureStatus)
            : category === 'elogio'
              ? 'elogio_oficial'
              : 'outro';
          const elogioScope = VALID_ELOGIO_SCOPES.has(r.elogioScope)
            ? (r.elogioScope as ElogioScope)
            : category === 'elogio'
              ? 'individual'
              : 'na';

          const rawFullText = unwrapExtractedBodyText(String(r.fullText || ''));
          const rawSource = String(r.publicationSource || '').trim();
          let publicationDate = String(r.publicationDate || '').trim();
          let bulletinNumber = String(r.bulletinNumber || '').trim();

          if (!bulletinNumber) {
            bulletinNumber =
              extractBulletinFromText(rawSource) || extractBulletinFromText(rawFullText);
          }

          const parsedDateFromSelf = extractDateFromText(
            publicationDate || rawSource || rawFullText
          );
          if (!publicationDate && parsedDateFromSelf.dateStr) {
            publicationDate = parsedDateFromSelf.dateStr;
          }

          const yearNum =
            Number.isFinite(Number(r.year)) && Number(r.year) > 1900
              ? Number(r.year)
              : parsedDateFromSelf.year || new Date().getFullYear();
          let monthNum =
            Number.isFinite(Number(r.month)) && Number(r.month) >= 1 && Number(r.month) <= 12
              ? Number(r.month)
              : parsedDateFromSelf.month || 1;

          // If fullText starts with MONTH/YEAR: (e.g. "MAIO/2018:"), ensure month matches it
          const leadingMonthMatch = rawFullText.match(
            /^(JANEIRO|FEVEREIRO|MAR[ÇC]O|ABRIL|MAIO|JUNHO|JULHO|AGOSTO|SETEMBRO|OUTUBRO|NOVEMBRO|DEZEMBRO)\s*\/\s*(\d{4})\s*:/i
          );
          if (leadingMonthMatch) {
            const ptM = PT_MONTHS_MAP[leadingMonthMatch[1].toLowerCase()];
            if (ptM) monthNum = ptM;
          }

          return {
            category,
            year: yearNum,
            month: monthNum,
            publicationDate,
            bulletinNumber,
            recordType: String(r.recordType || '').trim(),
            nature: String(r.nature || '').trim(),
            sanction: String(r.sanction || '').trim(),
            procedureStatus,
            elogioScope,
            fullText: rawFullText,
            publicationSource: rawSource || bulletinNumber,
            needsReview: Boolean(r.needsReview),
            reviewReason: String(r.reviewReason || '').trim(),
          };
        })
    : [];

  // Deterministic inheritance for "PELO MESMO BCG/BGE..." entries from preceding record in same category & year
  for (let i = 0; i < safeRecords.length; i++) {
    const rec = safeRecords[i];
    if (/^PELO\s+MESMO\b/i.test(rec.fullText)) {
      for (let j = i - 1; j >= 0; j--) {
        const prev = safeRecords[j];
        if (prev.category === rec.category && prev.year === rec.year) {
          if (!rec.bulletinNumber && prev.bulletinNumber) {
            rec.bulletinNumber = prev.bulletinNumber;
            if (!rec.publicationSource) rec.publicationSource = prev.bulletinNumber;
          }
          if (!rec.publicationDate && prev.publicationDate) {
            rec.publicationDate = prev.publicationDate;
          }
          if (prev.month && rec.month === 1 && !extractDateFromText(rec.fullText).month) {
            rec.month = prev.month;
          }
          break;
        }
      }
    }
  }

  const detectedName = String(parsed.detectedName || '').trim();
  const detectedRgPm = cleanDetectedRgPm(String(parsed.detectedRgPm || ''));
  const detectedRank = canonicalizeRank(String(parsed.detectedRank || ''));
  const detectedInclusionDate = String(parsed.detectedInclusionDate || '').trim();
  const detectedBulletin = String(parsed.detectedBulletin || '').trim();
  const detectedUpm = String(parsed.detectedUpm || '').trim();
  const detectedBehavior = canonicalizeBehavior(String(parsed.detectedBehavior || ''));

  const fallbackText =
    safeRecords.length > 0
      ? [
          `${detectedRank} ${detectedName}${detectedRgPm ? ` — RG PM ${detectedRgPm}` : ''}`.trim(),
          ...safeRecords.map(
            (r) => `[${r.year}/${String(r.month).padStart(2, '0')} · ${r.category}] ${r.fullText}`
          ),
        ]
          .filter(Boolean)
          .join('\n\n')
      : '';

  return {
    detectedName,
    detectedRgPm,
    detectedRank,
    detectedInclusionDate,
    detectedBulletin,
    detectedUpm,
    detectedBehavior,
    extractedFullText:
      preExtractedText || String(parsed.extractedFullText || '').trim() || fallbackText,
    yearsWithNoAlterations: Array.isArray(parsed.yearsWithNoAlterations)
      ? parsed.yearsWithNoAlterations.map((y) => String(y).trim()).filter(Boolean)
      : [],
    records: safeRecords,
    hasDoubtOrIncompleteOcr: Boolean(parsed.hasDoubtOrIncompleteOcr),
    aiNotes: String(parsed.aiNotes || '').trim(),
  };
}
