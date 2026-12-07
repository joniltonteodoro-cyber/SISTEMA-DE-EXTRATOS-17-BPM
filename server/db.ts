import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { randomUUID } from 'node:crypto';
import {
  DEFAULT_CLOSING_TEMPLATE,
  LEGACY_DEFAULT_CLOSING_TEMPLATE,
} from '../src/lib/closingText.ts';

export const DATA_DIR = path.resolve(process.cwd(), 'data');
export const UPLOADS_DIR = path.resolve(DATA_DIR, 'uploads');
export const EXPORTS_DIR = path.resolve(DATA_DIR, 'exports');
export const DB_PATH = path.resolve(DATA_DIR, 'pmmt.db');

fs.mkdirSync(DATA_DIR, { recursive: true });
fs.mkdirSync(UPLOADS_DIR, { recursive: true });
fs.mkdirSync(EXPORTS_DIR, { recursive: true });

export const db = new DatabaseSync(DB_PATH);

db.exec('PRAGMA journal_mode = WAL;');
db.exec('PRAGMA foreign_keys = ON;');

db.exec(`
  CREATE TABLE IF NOT EXISTS users (
    id TEXT PRIMARY KEY,
    username TEXT UNIQUE NOT NULL,
    fullName TEXT NOT NULL,
    rank TEXT NOT NULL,
    role TEXT NOT NULL CHECK (role IN ('administrador', 'operador', 'consulta')),
    passwordHash TEXT NOT NULL,
    active INTEGER NOT NULL DEFAULT 1,
    createdAt TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS folders (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    parentId TEXT REFERENCES folders(id) ON DELETE SET NULL,
    archived INTEGER NOT NULL DEFAULT 0,
    sortOrder INTEGER NOT NULL DEFAULT 0,
    createdAt TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS militares (
    id TEXT PRIMARY KEY,
    rgPm TEXT UNIQUE NOT NULL,
    fullName TEXT NOT NULL,
    rank TEXT NOT NULL,
    inclusionDate TEXT NOT NULL DEFAULT '',
    inclusionBulletin TEXT NOT NULL DEFAULT '',
    upm TEXT NOT NULL DEFAULT '',
    behavior TEXT NOT NULL DEFAULT 'Bom',
    functionalStatus TEXT NOT NULL DEFAULT 'Ativo',
    notes TEXT NOT NULL DEFAULT '',
    folderId TEXT REFERENCES folders(id) ON DELETE SET NULL,
    archived INTEGER NOT NULL DEFAULT 0,
    createdAt TEXT NOT NULL,
    updatedAt TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS imported_documents (
    id TEXT PRIMARY KEY,
    militarId TEXT REFERENCES militares(id) ON DELETE SET NULL,
    originalFilename TEXT NOT NULL,
    mimeType TEXT NOT NULL,
    fileSize INTEGER NOT NULL,
    storedPath TEXT NOT NULL,
    extractedText TEXT NOT NULL DEFAULT '',
    detectedName TEXT NOT NULL DEFAULT '',
    detectedRgPm TEXT NOT NULL DEFAULT '',
    detectedRank TEXT NOT NULL DEFAULT '',
    detectedInclusionDate TEXT NOT NULL DEFAULT '',
    detectedBulletin TEXT NOT NULL DEFAULT '',
    detectedUpm TEXT NOT NULL DEFAULT '',
    detectedBehavior TEXT NOT NULL DEFAULT '',
    yearsWithNoAlterationsJson TEXT NOT NULL DEFAULT '[]',
    discrepanciesJson TEXT NOT NULL DEFAULT '[]',
    aiNotes TEXT NOT NULL DEFAULT '',
    reviewStatus TEXT NOT NULL DEFAULT 'pendente_conferencia',
    reviewNotes TEXT NOT NULL DEFAULT '',
    uploadedBy TEXT NOT NULL,
    createdAt TEXT NOT NULL,
    updatedAt TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS alteration_records (
    id TEXT PRIMARY KEY,
    militarId TEXT NOT NULL REFERENCES militares(id) ON DELETE CASCADE,
    documentId TEXT REFERENCES imported_documents(id) ON DELETE SET NULL,
    category TEXT NOT NULL,
    year INTEGER NOT NULL,
    month INTEGER NOT NULL DEFAULT 1,
    publicationDate TEXT NOT NULL DEFAULT '',
    bulletinNumber TEXT NOT NULL DEFAULT '',
    recordType TEXT NOT NULL DEFAULT '',
    nature TEXT NOT NULL DEFAULT '',
    sanction TEXT NOT NULL DEFAULT '',
    procedureStatus TEXT NOT NULL DEFAULT 'outro',
    elogioScope TEXT NOT NULL DEFAULT 'na',
    fullText TEXT NOT NULL,
    publicationSource TEXT NOT NULL DEFAULT '',
    needsReview INTEGER NOT NULL DEFAULT 0,
    reviewReason TEXT NOT NULL DEFAULT '',
    verified INTEGER NOT NULL DEFAULT 0,
    createdAt TEXT NOT NULL,
    updatedAt TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS generated_extracts (
    id TEXT PRIMARY KEY,
    militarId TEXT NOT NULL REFERENCES militares(id) ON DELETE CASCADE,
    mode TEXT NOT NULL CHECK (mode IN ('sem_alteracoes', 'com_alteracoes')),
    title TEXT NOT NULL,
    locationDate TEXT NOT NULL,
    commanderName TEXT NOT NULL,
    commanderRank TEXT NOT NULL,
    commanderRgPm TEXT NOT NULL,
    commanderTitle TEXT NOT NULL,
    closingText TEXT NOT NULL,
    pdfPath TEXT NOT NULL DEFAULT '',
    docxPath TEXT NOT NULL DEFAULT '',
    snapshotJson TEXT NOT NULL DEFAULT '{}',
    generatedBy TEXT NOT NULL,
    createdAt TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS system_settings (
    id TEXT PRIMARY KEY,
    institutionHeaderLine1 TEXT NOT NULL,
    institutionHeaderLine2 TEXT NOT NULL,
    institutionHeaderLine3 TEXT NOT NULL,
    institutionHeaderLine4 TEXT NOT NULL,
    unitLocation TEXT NOT NULL,
    commanderName TEXT NOT NULL,
    commanderRank TEXT NOT NULL,
    commanderRgPm TEXT NOT NULL,
    commanderTitle TEXT NOT NULL,
    closingTemplate TEXT NOT NULL,
    updatedAt TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS audit_logs (
    id TEXT PRIMARY KEY,
    userId TEXT NOT NULL,
    userName TEXT NOT NULL,
    userRole TEXT NOT NULL,
    militarId TEXT,
    action TEXT NOT NULL,
    entityType TEXT NOT NULL,
    entityId TEXT NOT NULL,
    details TEXT NOT NULL DEFAULT '',
    createdAt TEXT NOT NULL
  );
`);

function ensureColumn(table: string, column: string, definition: string) {
  const cols = db.prepare(`PRAGMA table_info(${table})`).all() as Array<{ name: string }>;
  if (!cols.some((c) => c.name === column)) {
    db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition};`);
  }
}

// Idempotent Google Drive schema extensions
ensureColumn('system_settings', 'driveParentFolderId', "TEXT NOT NULL DEFAULT ''");
ensureColumn('system_settings', 'driveParentFolderName', "TEXT NOT NULL DEFAULT ''");
ensureColumn('system_settings', 'driveMainFolderId', "TEXT NOT NULL DEFAULT ''");
ensureColumn('system_settings', 'driveCadastrosFolderId', "TEXT NOT NULL DEFAULT ''");
ensureColumn('system_settings', 'driveFolhasFolderId', "TEXT NOT NULL DEFAULT ''");
ensureColumn('system_settings', 'driveExtratosFolderId', "TEXT NOT NULL DEFAULT ''");
ensureColumn('system_settings', 'drivePendentesFolderId', "TEXT NOT NULL DEFAULT ''");
ensureColumn('system_settings', 'driveArquivoFolderId', "TEXT NOT NULL DEFAULT ''");
ensureColumn('system_settings', 'driveIndexFileId', "TEXT NOT NULL DEFAULT ''");
ensureColumn('system_settings', 'driveIndexModifiedTime', "TEXT NOT NULL DEFAULT ''");
ensureColumn('system_settings', 'driveConnectedEmail', "TEXT NOT NULL DEFAULT ''");

ensureColumn('folders', 'driveFolderId', "TEXT NOT NULL DEFAULT ''");

ensureColumn('militares', 'driveFolderId', "TEXT NOT NULL DEFAULT ''");
ensureColumn('militares', 'driveSubDadosId', "TEXT NOT NULL DEFAULT ''");
ensureColumn('militares', 'driveSubFolhasId', "TEXT NOT NULL DEFAULT ''");
ensureColumn('militares', 'driveSubElogiosId', "TEXT NOT NULL DEFAULT ''");
ensureColumn('militares', 'driveSubPunicoesId', "TEXT NOT NULL DEFAULT ''");
ensureColumn('militares', 'driveSubOutrasId', "TEXT NOT NULL DEFAULT ''");
ensureColumn('militares', 'driveSubExtratosId', "TEXT NOT NULL DEFAULT ''");
ensureColumn('militares', 'driveDadosJsonFileId', "TEXT NOT NULL DEFAULT ''");
ensureColumn('militares', 'driveElogiosJsonFileId', "TEXT NOT NULL DEFAULT ''");
ensureColumn('militares', 'drivePunicoesJsonFileId', "TEXT NOT NULL DEFAULT ''");
ensureColumn('militares', 'driveOutrasJsonFileId', "TEXT NOT NULL DEFAULT ''");
ensureColumn('militares', 'driveHistoricoJsonFileId', "TEXT NOT NULL DEFAULT ''");
ensureColumn('militares', 'driveLastModifiedTime', "TEXT NOT NULL DEFAULT ''");

ensureColumn('imported_documents', 'driveFileId', "TEXT NOT NULL DEFAULT ''");
ensureColumn('imported_documents', 'driveWebViewLink', "TEXT NOT NULL DEFAULT ''");
ensureColumn('imported_documents', 'driveFolderId', "TEXT NOT NULL DEFAULT ''");
ensureColumn('imported_documents', 'documentType', "TEXT NOT NULL DEFAULT 'folha_alteracao'");

ensureColumn('users', 'rgPm', "TEXT NOT NULL DEFAULT ''");
ensureColumn('users', 'functionalTitle', "TEXT NOT NULL DEFAULT ''");

ensureColumn('generated_extracts', 'version', 'INTEGER NOT NULL DEFAULT 1');
ensureColumn('generated_extracts', 'drafterName', "TEXT NOT NULL DEFAULT ''");
ensureColumn('generated_extracts', 'drafterRank', "TEXT NOT NULL DEFAULT ''");
ensureColumn('generated_extracts', 'drafterRgPm', "TEXT NOT NULL DEFAULT ''");
ensureColumn('generated_extracts', 'drafterTitle', "TEXT NOT NULL DEFAULT ''");
ensureColumn('generated_extracts', 'drivePdfFileId', "TEXT NOT NULL DEFAULT ''");
ensureColumn('generated_extracts', 'drivePdfWebViewLink', "TEXT NOT NULL DEFAULT ''");
ensureColumn('generated_extracts', 'driveDocxFileId', "TEXT NOT NULL DEFAULT ''");
ensureColumn('generated_extracts', 'driveDocxWebViewLink', "TEXT NOT NULL DEFAULT ''");
ensureColumn('militares', 'matricula', "TEXT NOT NULL DEFAULT ''");
ensureColumn('militares', 'tercoConstitucionalNote', "TEXT NOT NULL DEFAULT ''");
ensureColumn('system_settings', 'pcArchiveCustomPath', "TEXT NOT NULL DEFAULT ''");

db.exec(`
  CREATE TABLE IF NOT EXISTS vacation_records (
    id TEXT PRIMARY KEY,
    militarId TEXT NOT NULL REFERENCES militares(id) ON DELETE CASCADE,
    documentId TEXT REFERENCES imported_documents(id) ON DELETE SET NULL,
    periodStart TEXT NOT NULL,
    periodEnd TEXT NOT NULL,
    situation TEXT NOT NULL DEFAULT 'GOZADA',
    bulletinNumber TEXT NOT NULL DEFAULT '',
    startDate TEXT NOT NULL DEFAULT '',
    daysTotal INTEGER NOT NULL DEFAULT 30,
    daysEnjoyed INTEGER NOT NULL DEFAULT 30,
    notes TEXT NOT NULL DEFAULT '',
    needsReview INTEGER NOT NULL DEFAULT 0,
    verified INTEGER NOT NULL DEFAULT 1,
    createdAt TEXT NOT NULL,
    updatedAt TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS license_premium_quinquenios (
    id TEXT PRIMARY KEY,
    militarId TEXT NOT NULL REFERENCES militares(id) ON DELETE CASCADE,
    documentId TEXT REFERENCES imported_documents(id) ON DELETE SET NULL,
    periodStart TEXT NOT NULL,
    periodEnd TEXT NOT NULL,
    concessionBulletin TEXT NOT NULL DEFAULT '',
    grantedDays INTEGER NOT NULL DEFAULT 90,
    enjoymentsJson TEXT NOT NULL DEFAULT '[]',
    notes TEXT NOT NULL DEFAULT '',
    needsReview INTEGER NOT NULL DEFAULT 0,
    verified INTEGER NOT NULL DEFAULT 1,
    createdAt TEXT NOT NULL,
    updatedAt TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS averbacao_records (
    id TEXT PRIMARY KEY,
    militarId TEXT NOT NULL REFERENCES militares(id) ON DELETE CASCADE,
    documentId TEXT REFERENCES imported_documents(id) ON DELETE SET NULL,
    description TEXT NOT NULL,
    origin TEXT NOT NULL DEFAULT '',
    years INTEGER NOT NULL DEFAULT 0,
    months INTEGER NOT NULL DEFAULT 0,
    days INTEGER NOT NULL DEFAULT 0,
    bulletinNumber TEXT NOT NULL DEFAULT '',
    notes TEXT NOT NULL DEFAULT '',
    verified INTEGER NOT NULL DEFAULT 1,
    createdAt TEXT NOT NULL,
    updatedAt TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS vacation_lp_extracts (
    id TEXT PRIMARY KEY,
    militarId TEXT NOT NULL REFERENCES militares(id) ON DELETE CASCADE,
    version INTEGER NOT NULL DEFAULT 1,
    title TEXT NOT NULL,
    referenceDate TEXT NOT NULL,
    locationDate TEXT NOT NULL,
    headerLinesJson TEXT NOT NULL DEFAULT '[]',
    serviceTimeFormatted TEXT NOT NULL DEFAULT '',
    effectiveTimeFormatted TEXT NOT NULL DEFAULT '',
    averbadoTimeFormatted TEXT NOT NULL DEFAULT '',
    tercoNote TEXT NOT NULL DEFAULT '',
    commanderName TEXT NOT NULL,
    commanderRank TEXT NOT NULL,
    commanderRgPm TEXT NOT NULL DEFAULT '',
    commanderTitle TEXT NOT NULL,
    drafterName TEXT NOT NULL,
    drafterRank TEXT NOT NULL,
    drafterRgPm TEXT NOT NULL DEFAULT '',
    drafterTitle TEXT NOT NULL,
    pdfPath TEXT NOT NULL DEFAULT '',
    docxPath TEXT NOT NULL DEFAULT '',
    snapshotJson TEXT NOT NULL DEFAULT '{}',
    generatedBy TEXT NOT NULL,
    createdAt TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS certificate_counters (
    year INTEGER PRIMARY KEY,
    lastNumber INTEGER NOT NULL DEFAULT 0,
    unitSuffix TEXT NOT NULL DEFAULT 'DA/NPM/2°PEL/17°BPM',
    updatedAt TEXT NOT NULL
  );
`);

ensureColumn('vacation_lp_extracts', 'certificateNumber', 'INTEGER NOT NULL DEFAULT 0');
ensureColumn('vacation_lp_extracts', 'certificateYear', 'INTEGER NOT NULL DEFAULT 0');
ensureColumn('vacation_lp_extracts', 'certificateCode', "TEXT NOT NULL DEFAULT ''");

export function initDefaults() {
  const now = new Date().toISOString();

  const existingSettings = db
    .prepare('SELECT id, closingTemplate FROM system_settings WHERE id = ?')
    .get('default') as { id: string; closingTemplate?: string } | undefined;

  if (!existingSettings) {
    db.prepare(`
      INSERT INTO system_settings (
        id, institutionHeaderLine1, institutionHeaderLine2,
        institutionHeaderLine3, institutionHeaderLine4,
        unitLocation, commanderName, commanderRank, commanderRgPm,
        commanderTitle, closingTemplate, updatedAt
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      'default',
      'POLÍCIA MILITAR DO ESTADO DE MATO GROSSO',
      '6° COMANDO REGIONAL',
      '17° BATALHÃO DE MIRASSOL D’OESTE',
      'DIVISÃO ADMINISTRATIVA',
      'Quartel em Salto do Céu - MT',
      'NOME DO COMANDANTE',
      '2º Ten PM',
      '000.000',
      'Comandante do NPM de Salto do Céu',
      DEFAULT_CLOSING_TEMPLATE,
      now
    );
  } else if (existingSettings.closingTemplate === LEGACY_DEFAULT_CLOSING_TEMPLATE) {
    db.prepare('UPDATE system_settings SET closingTemplate = ?, updatedAt = ? WHERE id = ?').run(
      DEFAULT_CLOSING_TEMPLATE,
      now,
      'default'
    );
  }

  const folderCount = db.prepare('SELECT COUNT(*) as total FROM folders').get() as { total: number };
  if (folderCount.total === 0) {
    const bpmId = randomUUID();
    const npmId = randomUUID();
    const insertFolder = db.prepare(
      'INSERT INTO folders (id, name, parentId, archived, sortOrder, createdAt) VALUES (?, ?, ?, 0, ?, ?)'
    );
    insertFolder.run(bpmId, '17º BPM', null, 1, now);
    insertFolder.run(npmId, 'NPM SALTO DO CÉU', bpmId, 1, now);

    const subFolders = [
      'OFICIAIS',
      'SUBTENENTES E SARGENTOS',
      'CABOS',
      'SOLDADOS',
      'MILITARES SEM ALTERAÇÕES',
      'MILITARES COM ALTERAÇÕES',
      'EXTRATOS GERADOS',
      'DOCUMENTOS PENDENTES',
    ];
    subFolders.forEach((name, idx) => {
      insertFolder.run(randomUUID(), name, npmId, idx + 1, now);
    });
  }
}

initDefaults();

export function writeAuditLog(params: {
  userId: string;
  userName: string;
  userRole: string;
  militarId?: string | null;
  action: string;
  entityType: string;
  entityId: string;
  details: string;
}) {
  db.prepare(`
    INSERT INTO audit_logs (id, userId, userName, userRole, militarId, action, entityType, entityId, details, createdAt)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    randomUUID(),
    params.userId,
    params.userName,
    params.userRole,
    params.militarId ?? null,
    params.action,
    params.entityType,
    params.entityId,
    params.details,
    new Date().toISOString()
  );
}

export function normalizeRgPm(rg: string): string {
  return rg.replace(/\s+/g, '').replace(/[^0-9A-Za-z.-]/g, '').toUpperCase();
}

export function rgPmMatchKey(rg: string): string {
  return String(rg || '')
    .replace(/\b(RG|PM|MT|N[º°]?)\b/gi, '')
    .replace(/[^0-9A-Za-z]/g, '')
    .toUpperCase();
}

