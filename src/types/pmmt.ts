export type UserRole = 'administrador' | 'operador' | 'consulta';

export interface AuthUser {
  id: string;
  username: string;
  fullName: string;
  rank: string;
  rgPm?: string;
  functionalTitle?: string;
  role: UserRole;
  active: boolean;
  createdAt: string;
}

export const ALTERATION_CATEGORIES = [
  { id: 'elogio', label: 'Elogios', sectionTitle: 'ELOGIO' },
  { id: 'punicao', label: 'Punições Disciplinares', sectionTitle: 'PUNIÇÕES DISCIPLINARES' },
  { id: 'recompensa_bravura', label: 'Recompensa (Art. 65 – Promoção por Bravura)', sectionTitle: 'RECOMPENSA PREVISTA NO ART. 65 DA PROMOÇÃO POR BRAVURA' },
  { id: 'placa', label: 'Placas', sectionTitle: 'PLACAS' },
  { id: 'referencia_elogiosa', label: 'Referência Elogiosa', sectionTitle: 'REFERÊNCIA ELOGIOSA' },
  { id: 'medalha_tempo_servico', label: 'Medalha de Tempo de Serviço', sectionTitle: 'MEDALHA DE TEMPO DE SERVIÇO' },
  { id: 'mocao_aplauso', label: 'Moção de Aplauso', sectionTitle: 'MOÇÃO DE APLAUSO' },
  { id: 'mocao_louvor', label: 'Moção de Louvor', sectionTitle: 'MOÇÃO DE LOUVOR' },
  { id: 'diploma_cidadao', label: 'Diploma de Cidadão', sectionTitle: 'DIPLOMA DE CIDADÃO' },
  { id: 'recompensa_rdpmmt', label: 'Recompensa (RDPMMT e Art. 267 Estatuto PMMT)', sectionTitle: 'RECOMPENSA PREVISTA NO RDPMMT E ART. 267 DO ESTATUTO DA PMMT' },
  { id: 'sentenca', label: 'Sentença Condenatória ou Absolutória', sectionTitle: 'SENTENÇA CONDENATÓRIA OU ABSOLUTÓRIA' },
  { id: 'conselho_desercao', label: 'Conselho de Disciplina e Processo de Deserção', sectionTitle: 'CONSELHO DE DISCIPLINA E PROCESSO DE DESERÇÃO' },
] as const;

export type AlterationCategoryId = (typeof ALTERATION_CATEGORIES)[number]['id'];

export type ProcedureStatus =
  | 'elogio_oficial'
  | 'punicao_aplicada'
  | 'sindicancia'
  | 'investigacao'
  | 'absolvicao'
  | 'em_andamento'
  | 'outro';

export type ElogioScope = 'individual' | 'coletivo' | 'na';

export interface Militar {
  id: string;
  rgPm: string;
  matricula?: string;
  fullName: string;
  rank: string;
  inclusionDate: string;
  inclusionBulletin: string;
  upm: string;
  behavior: string;
  functionalStatus: string;
  notes: string;
  tercoConstitucionalNote?: string;
  folderId: string | null;
  archived: boolean;
  driveFolderId?: string;
  driveSubDadosId?: string;
  driveSubFolhasId?: string;
  driveSubElogiosId?: string;
  driveSubPunicoesId?: string;
  driveSubOutrasId?: string;
  driveSubExtratosId?: string;
  driveDadosJsonFileId?: string;
  driveElogiosJsonFileId?: string;
  drivePunicoesJsonFileId?: string;
  driveOutrasJsonFileId?: string;
  driveHistoricoJsonFileId?: string;
  driveLastModifiedTime?: string;
  createdAt: string;
  updatedAt: string;
}

export interface Folder {
  id: string;
  name: string;
  parentId: string | null;
  archived: boolean;
  sortOrder: number;
  driveFolderId?: string;
  createdAt: string;
}

export interface DiscrepancyItem {
  field: string;
  label: string;
  cadastroValue: string;
  documentValue: string;
}

export interface ImportedDocument {
  id: string;
  militarId: string | null;
  originalFilename: string;
  mimeType: string;
  fileSize: number;
  storedPath: string;
  extractedText: string;
  detectedName: string;
  detectedRgPm: string;
  detectedRank: string;
  detectedInclusionDate: string;
  detectedBulletin: string;
  detectedUpm: string;
  detectedBehavior: string;
  yearsWithNoAlterations: string[];
  discrepancies: DiscrepancyItem[];
  aiNotes: string;
  reviewStatus: 'pendente_conferencia' | 'conferido' | 'rejeitado';
  reviewNotes: string;
  documentType?:
    | 'extrato_base'
    | 'folha_alteracao'
    | 'nova_publicacao'
    | 'lp_ferias_base'
    | 'folha_ferias'
    | 'folha_licenca_premio'
    | 'folha_averbacao'
    | 'folha_ferias_lp_auto';
  uploadedBy: string;
  driveFileId?: string;
  driveWebViewLink?: string;
  driveFolderId?: string;
  createdAt: string;
  updatedAt: string;
}

export interface AlterationRecord {
  id: string;
  militarId: string;
  documentId: string | null;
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
  verified: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface GeneratedExtract {
  id: string;
  militarId: string;
  mode: 'sem_alteracoes' | 'com_alteracoes';
  version?: number;
  title: string;
  locationDate: string;
  commanderName: string;
  commanderRank: string;
  commanderRgPm: string;
  commanderTitle: string;
  drafterName?: string;
  drafterRank?: string;
  drafterRgPm?: string;
  drafterTitle?: string;
  closingText: string;
  pdfPath: string;
  docxPath: string;
  drivePdfFileId?: string;
  drivePdfWebViewLink?: string;
  driveDocxFileId?: string;
  driveDocxWebViewLink?: string;
  generatedBy: string;
  createdAt: string;
}

export interface SystemSettings {
  institutionHeaderLine1: string;
  institutionHeaderLine2: string;
  institutionHeaderLine3: string;
  institutionHeaderLine4: string;
  unitLocation: string;
  commanderName: string;
  commanderRank: string;
  commanderRgPm: string;
  commanderTitle: string;
  closingTemplate: string;
  driveParentFolderId?: string;
  driveParentFolderName?: string;
  driveMainFolderId?: string;
  driveCadastrosFolderId?: string;
  driveFolhasFolderId?: string;
  driveExtratosFolderId?: string;
  drivePendentesFolderId?: string;
  driveArquivoFolderId?: string;
  driveIndexFileId?: string;
  driveIndexModifiedTime?: string;
  driveConnectedEmail?: string;
  updatedAt: string;
}

export interface AuditLog {
  id: string;
  userId: string;
  userName: string;
  userRole: string;
  militarId: string | null;
  action: string;
  entityType: string;
  entityId: string;
  details: string;
  createdAt: string;
}

export interface DashboardStats {
  totalMilitares: number;
  totalDocuments: number;
  totalExtracts: number;
  militaresSemAlteracoes: number;
  militaresComElogios: number;
  militaresComPunicoes: number;
  documentosPendentes: number;
}

export const PMMT_RANKS = [
  'Cel PM',
  'Ten Cel PM',
  'Maj PM',
  'Cap PM',
  '1º Ten PM',
  '2º Ten PM',
  'Asp Of PM',
  'Subten PM',
  '1º Sgt PM',
  '2º Sgt PM',
  '3º Sgt PM',
  'Cb PM',
  'Sd PM',
] as const;

export const BEHAVIOR_CLASSIFICATIONS = [
  'Excepcional',
  'Ótimo',
  'Bom',
  'Insuficiente',
  'Mau',
  'Não Informado',
] as const;

export const FUNCTIONAL_STATUSES = [
  'Ativo',
  'Agregado',
  'À Disposição',
  'Licença / Afastamento',
  'Reserva Remunerada',
  'Reformado',
] as const;

export const MONTH_NAMES_PT = [
  'Janeiro',
  'Fevereiro',
  'Março',
  'Abril',
  'Maio',
  'Junho',
  'Julho',
  'Agosto',
  'Setembro',
  'Outubro',
  'Novembro',
  'Dezembro',
] as const;

export type VacationSituation = 'GOZADA' | 'NADA_CONSTA' | 'PENDENTE' | 'PARCIAL' | 'INTERROMPIDA';

export interface VacationRecord {
  id: string;
  militarId: string;
  documentId: string | null;
  periodStart: string;
  periodEnd: string;
  situation: string;
  bulletinNumber: string;
  startDate: string;
  daysTotal: number;
  daysEnjoyed: number;
  notes: string;
  needsReview: boolean;
  verified: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface LicensePremiumEnjoyment {
  days: number;
  bulletin: string;
  startDate: string;
  customText?: string;
}

export interface LicensePremiumQuinquenio {
  id: string;
  militarId: string;
  documentId: string | null;
  periodStart: string;
  periodEnd: string;
  concessionBulletin: string;
  grantedDays: number;
  enjoyments: LicensePremiumEnjoyment[];
  notes: string;
  needsReview: boolean;
  verified: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface AverbacaoRecord {
  id: string;
  militarId: string;
  documentId: string | null;
  description: string;
  origin: string;
  years: number;
  months: number;
  days: number;
  bulletinNumber: string;
  notes: string;
  verified: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface VacationLpExtract {
  id: string;
  militarId: string;
  version: number;
  certificateNumber?: number;
  certificateYear?: number;
  certificateCode?: string;
  title: string;
  referenceDate: string;
  locationDate: string;
  headerLines: string[];
  serviceTimeFormatted: string;
  effectiveTimeFormatted: string;
  averbadoTimeFormatted: string;
  tercoNote: string;
  commanderName: string;
  commanderRank: string;
  commanderRgPm: string;
  commanderTitle: string;
  drafterName: string;
  drafterRank: string;
  drafterRgPm: string;
  drafterTitle: string;
  pdfPath: string;
  docxPath: string;
  generatedBy: string;
  createdAt: string;
}

export const DEFAULT_TERCO_CONSTITUCIONAL_NOTE =
  'Informo que não fora realizada pesquisa referente ao terço constitucional de férias em razão de inoperância do sistema.';

export const DEFAULT_CERTIFICATE_UNIT_SUFFIX = 'DA/NPM/2°PEL/17°BPM';

