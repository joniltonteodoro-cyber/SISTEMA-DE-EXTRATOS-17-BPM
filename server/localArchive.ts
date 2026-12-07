import fs from 'node:fs';
import path from 'node:path';
import JSZip from 'jszip';
import { DATA_DIR, EXPORTS_DIR, UPLOADS_DIR, db, normalizeRgPm } from './db.ts';
import type { AlterationRecord, Militar, SystemSettings } from '../src/types/pmmt.ts';

export const DEFAULT_PC_ARCHIVE_ROOT = path.resolve(DATA_DIR, 'arquivo_pc', 'GESTÃO DE ALTERAÇÕES – PMMT');
export const PC_ARCHIVE_ROOT = DEFAULT_PC_ARCHIVE_ROOT;

export function getCustomArchivePathSetting(): string {
  try {
    const row = db
      .prepare('SELECT pcArchiveCustomPath FROM system_settings WHERE id = ?')
      .get('default') as { pcArchiveCustomPath?: string } | undefined;
    return String(row?.pcArchiveCustomPath || '').trim();
  } catch {
    return '';
  }
}

export function resolveTargetArchiveRoot(customPath: string): string {
  const trimmed = String(customPath || '').trim();
  if (!trimmed) return DEFAULT_PC_ARCHIVE_ROOT;
  const resolved = path.resolve(trimmed);
  const base = path.basename(resolved).toUpperCase();
  if (base.includes('GESTÃO') || base.includes('GESTAO')) {
    return resolved;
  }
  return path.join(resolved, 'GESTÃO ADMINISTRATIVA – PMMT');
}

export function getPcArchiveRoot(): string {
  return resolveTargetArchiveRoot(getCustomArchivePathSetting());
}

export const ROOT_FOLDERS = {
  CADASTROS: 'CADASTRO DE MILITARES',
  FOLHAS: 'FOLHAS DE ALTERAÇÕES ORIGINAIS',
  EXTRATOS: 'EXTRATOS GERADOS',
  PENDENTES: 'DOCUMENTOS PENDENTES',
  ARQUIVO: 'ARQUIVO ADMINISTRATIVO',
} as const;

export const MILITAR_SUBFOLDERS = {
  DADOS: 'DADOS FUNCIONAIS',
  FOLHAS: 'FOLHAS DE ALTERAÇÕES',
  ELOGIOS: 'ELOGIOS',
  PUNICOES: 'PUNIÇÕES DISCIPLINARES',
  OUTRAS: 'OUTRAS ALTERAÇÕES',
  EXTRATOS: 'EXTRATOS GERADOS',
} as const;

export function sanitizeFsName(input: string): string {
  return (input || 'SEM_NOME')
    .replace(/[/\\:*?"<>|]/g, '_')
    .replace(/\s+/g, ' ')
    .trim();
}

export function buildMilitarFolderName(militar: Pick<Militar, 'rank' | 'fullName' | 'rgPm'>): string {
  return sanitizeFsName(`${militar.rank} - ${militar.fullName} - RG ${militar.rgPm}`);
}

function getSystemSettingsSafe(): SystemSettings {
  const row = db.prepare('SELECT * FROM system_settings WHERE id = ?').get('default') as Record<string, unknown>;
  return {
    institutionHeaderLine1: String(row?.institutionHeaderLine1 || ''),
    institutionHeaderLine2: String(row?.institutionHeaderLine2 || ''),
    institutionHeaderLine3: String(row?.institutionHeaderLine3 || ''),
    institutionHeaderLine4: String(row?.institutionHeaderLine4 || ''),
    unitLocation: String(row?.unitLocation || ''),
    commanderName: String(row?.commanderName || ''),
    commanderRank: String(row?.commanderRank || ''),
    commanderRgPm: String(row?.commanderRgPm || ''),
    commanderTitle: String(row?.commanderTitle || ''),
    closingTemplate: String(row?.closingTemplate || ''),
    updatedAt: String(row?.updatedAt || new Date().toISOString()),
  };
}

function mapMilitar(row: Record<string, unknown>): Militar {
  return {
    id: String(row.id),
    rgPm: String(row.rgPm),
    fullName: String(row.fullName),
    rank: String(row.rank),
    inclusionDate: String(row.inclusionDate || ''),
    inclusionBulletin: String(row.inclusionBulletin || ''),
    upm: String(row.upm || ''),
    behavior: String(row.behavior || ''),
    functionalStatus: String(row.functionalStatus || 'Ativo'),
    notes: String(row.notes || ''),
    folderId: row.folderId ? String(row.folderId) : null,
    archived: Boolean(row.archived),
    createdAt: String(row.createdAt),
    updatedAt: String(row.updatedAt),
  };
}

function mapRecord(row: Record<string, unknown>): AlterationRecord {
  return {
    id: String(row.id),
    militarId: String(row.militarId),
    documentId: row.documentId ? String(row.documentId) : null,
    category: row.category as AlterationRecord['category'],
    year: Number(row.year),
    month: Number(row.month),
    publicationDate: String(row.publicationDate || ''),
    bulletinNumber: String(row.bulletinNumber || ''),
    recordType: String(row.recordType || ''),
    nature: String(row.nature || ''),
    sanction: String(row.sanction || ''),
    procedureStatus: row.procedureStatus as AlterationRecord['procedureStatus'],
    elogioScope: row.elogioScope as AlterationRecord['elogioScope'],
    fullText: String(row.fullText || ''),
    publicationSource: String(row.publicationSource || ''),
    needsReview: Boolean(row.needsReview),
    reviewReason: String(row.reviewReason || ''),
    verified: Boolean(row.verified),
    createdAt: String(row.createdAt),
    updatedAt: String(row.updatedAt),
  };
}

function ensureRootTree(): string {
  const archiveRoot = getPcArchiveRoot();
  fs.mkdirSync(archiveRoot, { recursive: true });
  for (const folder of Object.values(ROOT_FOLDERS)) {
    fs.mkdirSync(path.join(archiveRoot, folder), { recursive: true });
  }
  return archiveRoot;
}

export function syncMilitarLocalArchive(militarId: string): string | null {
  const row = db.prepare('SELECT * FROM militares WHERE id = ?').get(militarId) as
    | Record<string, unknown>
    | undefined;
  if (!row) return null;

  const archiveRoot = ensureRootTree();
  const militar = mapMilitar(row);
  const folderName = buildMilitarFolderName(militar);
  const milDir = path.join(archiveRoot, ROOT_FOLDERS.CADASTROS, folderName);

  for (const sub of Object.values(MILITAR_SUBFOLDERS)) {
    fs.mkdirSync(path.join(milDir, sub), { recursive: true });
  }

  const records = (
    db
      .prepare('SELECT * FROM alteration_records WHERE militarId = ? ORDER BY year ASC, month ASC, publicationDate ASC')
      .all(militarId) as Array<Record<string, unknown>>
  ).map(mapRecord);

  const documents = db
    .prepare('SELECT * FROM imported_documents WHERE militarId = ? ORDER BY createdAt DESC')
    .all(militarId) as Array<Record<string, unknown>>;

  const extracts = db
    .prepare('SELECT * FROM generated_extracts WHERE militarId = ? ORDER BY createdAt DESC')
    .all(militarId) as Array<Record<string, unknown>>;

  const logs = db
    .prepare('SELECT * FROM audit_logs WHERE militarId = ? ORDER BY createdAt DESC LIMIT 200')
    .all(militarId) as Array<Record<string, unknown>>;

  // DADOS FUNCIONAIS JSON
  fs.writeFileSync(
    path.join(milDir, MILITAR_SUBFOLDERS.DADOS, 'dados_militar.json'),
    JSON.stringify(
      {
        militar,
        resumo: {
          totalRegistros: records.length,
          elogios: records.filter((r) => r.category === 'elogio').length,
          punicoes: records.filter((r) => r.category === 'punicao').length,
          folhasImportadas: documents.length,
          extratosGerados: extracts.length,
        },
        atualizadoEm: new Date().toISOString(),
      },
      null,
      2
    ),
    'utf8'
  );

  fs.writeFileSync(
    path.join(milDir, MILITAR_SUBFOLDERS.DADOS, 'historico.json'),
    JSON.stringify({ militarId: militar.id, rgPm: militar.rgPm, logs }, null, 2),
    'utf8'
  );

  // ELOGIOS, PUNIÇÕES E OUTRAS ALTERAÇÕES JSONs
  const elogios = records.filter((r) => r.category === 'elogio');
  const punicoes = records.filter((r) => r.category === 'punicao');
  const outras = records.filter((r) => r.category !== 'elogio' && r.category !== 'punicao');

  fs.writeFileSync(
    path.join(milDir, MILITAR_SUBFOLDERS.ELOGIOS, 'elogios.json'),
    JSON.stringify({ rgPm: militar.rgPm, total: elogios.length, registros: elogios }, null, 2),
    'utf8'
  );

  fs.writeFileSync(
    path.join(milDir, MILITAR_SUBFOLDERS.PUNICOES, 'punicoes.json'),
    JSON.stringify({ rgPm: militar.rgPm, total: punicoes.length, registros: punicoes }, null, 2),
    'utf8'
  );

  fs.writeFileSync(
    path.join(milDir, MILITAR_SUBFOLDERS.OUTRAS, 'outras_alteracoes.json'),
    JSON.stringify({ rgPm: militar.rgPm, total: outras.length, registros: outras }, null, 2),
    'utf8'
  );

  // Copy original Folhas de Alterações to militar's FOLHAS DE ALTERAÇÕES & global FOLHAS DE ALTERAÇÕES ORIGINAIS
  const safeRg = normalizeRgPm(militar.rgPm);
  for (const doc of documents) {
    const stored = String(doc.storedPath || '');
    const origName = sanitizeFsName(String(doc.originalFilename || `documento_${doc.id}.pdf`));
    if (!stored) continue;
    const srcPath = path.resolve(UPLOADS_DIR, path.basename(stored));
    if (srcPath.startsWith(UPLOADS_DIR + path.sep) && fs.existsSync(srcPath)) {
      const destMil = path.join(milDir, MILITAR_SUBFOLDERS.FOLHAS, origName);
      if (!fs.existsSync(destMil)) {
        fs.copyFileSync(srcPath, destMil);
      }
      const destGlobal = path.join(
        archiveRoot,
        ROOT_FOLDERS.FOLHAS,
        sanitizeFsName(`RG_${safeRg}_${origName}`)
      );
      if (!fs.existsSync(destGlobal)) {
        fs.copyFileSync(srcPath, destGlobal);
      }
    }
  }

  // Copy generated PDF/DOCX extracts to militar's EXTRATOS GERADOS & global EXTRATOS GERADOS
  for (const ext of extracts) {
    const ver = Number(ext.version || 1);
    const modeTag = ext.mode === 'sem_alteracoes' ? 'Sem_Alteracoes' : 'Com_Alteracoes';
    const baseName = sanitizeFsName(`Extrato_PMMT_RG_${safeRg}_${modeTag}_v${ver}`);

    const pdfStored = String(ext.pdfPath || '');
    if (pdfStored) {
      const srcPdf = path.resolve(EXPORTS_DIR, path.basename(pdfStored));
      if (srcPdf.startsWith(EXPORTS_DIR + path.sep) && fs.existsSync(srcPdf)) {
        const destMilPdf = path.join(milDir, MILITAR_SUBFOLDERS.EXTRATOS, `${baseName}.pdf`);
        const destGlobalPdf = path.join(archiveRoot, ROOT_FOLDERS.EXTRATOS, `${baseName}.pdf`);
        if (!fs.existsSync(destMilPdf)) fs.copyFileSync(srcPdf, destMilPdf);
        if (!fs.existsSync(destGlobalPdf)) fs.copyFileSync(srcPdf, destGlobalPdf);
      }
    }

    const docxStored = String(ext.docxPath || '');
    if (docxStored) {
      const srcDocx = path.resolve(EXPORTS_DIR, path.basename(docxStored));
      if (srcDocx.startsWith(EXPORTS_DIR + path.sep) && fs.existsSync(srcDocx)) {
        const destMilDocx = path.join(milDir, MILITAR_SUBFOLDERS.EXTRATOS, `${baseName}.docx`);
        const destGlobalDocx = path.join(archiveRoot, ROOT_FOLDERS.EXTRATOS, `${baseName}.docx`);
        if (!fs.existsSync(destMilDocx)) fs.copyFileSync(srcDocx, destMilDocx);
        if (!fs.existsSync(destGlobalDocx)) fs.copyFileSync(srcDocx, destGlobalDocx);
      }
    }
  }

  // Also copy Férias e Licença Prêmio extracts (PDF/DOCX)
  const vacExtracts = db
    .prepare('SELECT * FROM vacation_lp_extracts WHERE militarId = ? ORDER BY createdAt DESC')
    .all(militarId) as Array<Record<string, unknown>>;
  for (const ext of vacExtracts) {
    const ver = Number(ext.version || 1);
    const certNum = ext.certificateNumber ? `_Cert_${String(ext.certificateNumber).padStart(2, '0')}_${ext.certificateYear || ''}` : '';
    const baseName = sanitizeFsName(`Extrato_Ferias_LP_RG_${safeRg}${certNum}_v${ver}`);

    const pdfStored = String(ext.pdfPath || '');
    if (pdfStored) {
      const srcPdf = path.resolve(EXPORTS_DIR, path.basename(pdfStored));
      if (srcPdf.startsWith(EXPORTS_DIR + path.sep) && fs.existsSync(srcPdf)) {
        const destMilPdf = path.join(milDir, MILITAR_SUBFOLDERS.EXTRATOS, `${baseName}.pdf`);
        const destGlobalPdf = path.join(archiveRoot, ROOT_FOLDERS.EXTRATOS, `${baseName}.pdf`);
        if (!fs.existsSync(destMilPdf)) fs.copyFileSync(srcPdf, destMilPdf);
        if (!fs.existsSync(destGlobalPdf)) fs.copyFileSync(srcPdf, destGlobalPdf);
      }
    }

    const docxStored = String(ext.docxPath || '');
    if (docxStored) {
      const srcDocx = path.resolve(EXPORTS_DIR, path.basename(docxStored));
      if (srcDocx.startsWith(EXPORTS_DIR + path.sep) && fs.existsSync(srcDocx)) {
        const destMilDocx = path.join(milDir, MILITAR_SUBFOLDERS.EXTRATOS, `${baseName}.docx`);
        const destGlobalDocx = path.join(archiveRoot, ROOT_FOLDERS.EXTRATOS, `${baseName}.docx`);
        if (!fs.existsSync(destMilDocx)) fs.copyFileSync(srcDocx, destMilDocx);
        if (!fs.existsSync(destGlobalDocx)) fs.copyFileSync(srcDocx, destGlobalDocx);
      }
    }
  }

  return milDir;
}

export function syncAllLocalArchive(): {
  rootPath: string;
  militaresCount: number;
  pendingDocsCount: number;
} {
  const archiveRoot = ensureRootTree();

  const allMilitares = (
    db.prepare('SELECT * FROM militares ORDER BY fullName ASC').all() as Array<Record<string, unknown>>
  ).map(mapMilitar);

  for (const m of allMilitares) {
    syncMilitarLocalArchive(m.id);
  }

  // Pending / unlinked documents -> DOCUMENTOS PENDENTES
  const pendingDocs = db
    .prepare("SELECT * FROM imported_documents WHERE reviewStatus = 'pendente_conferencia' OR militarId IS NULL")
    .all() as Array<Record<string, unknown>>;

  for (const doc of pendingDocs) {
    const stored = String(doc.storedPath || '');
    const origName = sanitizeFsName(String(doc.originalFilename || `pendente_${doc.id}.pdf`));
    if (!stored) continue;
    const srcPath = path.resolve(UPLOADS_DIR, path.basename(stored));
    if (srcPath.startsWith(UPLOADS_DIR + path.sep) && fs.existsSync(srcPath)) {
      const destPend = path.join(archiveRoot, ROOT_FOLDERS.PENDENTES, origName);
      if (!fs.existsSync(destPend)) {
        fs.copyFileSync(srcPath, destPend);
      }
    }
  }

  // Global administrative index + full backup JSON
  const settings = getSystemSettingsSafe();
  const folders = db.prepare('SELECT * FROM folders').all();
  const importedDocs = db.prepare('SELECT * FROM imported_documents').all();
  const records = db.prepare('SELECT * FROM alteration_records').all();
  const extracts = db.prepare('SELECT * FROM generated_extracts').all();
  const auditLogs = db.prepare('SELECT * FROM audit_logs ORDER BY createdAt DESC LIMIT 500').all();

  const indexData = {
    sistema: 'SISTEMA DE GESTÃO ADMINISTRATIVA – PMMT',
    armazenamento: 'Local no Computador (PC)',
    pastaArmazenamento: archiveRoot,
    atualizadoEm: new Date().toISOString(),
    totalMilitares: allMilitares.length,
    militares: allMilitares.map((m) => ({
      id: m.id,
      rgPm: m.rgPm,
      rank: m.rank,
      fullName: m.fullName,
      upm: m.upm,
      behavior: m.behavior,
      functionalStatus: m.functionalStatus,
      pastaLocal: buildMilitarFolderName(m),
    })),
  };

  fs.writeFileSync(
    path.join(archiveRoot, ROOT_FOLDERS.ARQUIVO, 'indice_geral.json'),
    JSON.stringify(indexData, null, 2),
    'utf8'
  );

  fs.writeFileSync(
    path.join(archiveRoot, ROOT_FOLDERS.ARQUIVO, 'backup_completo_pmmt.json'),
    JSON.stringify(
      {
        exportedAt: new Date().toISOString(),
        version: 1,
        folders,
        militares: allMilitares,
        imported_documents: importedDocs,
        alteration_records: records,
        generated_extracts: extracts,
        system_settings: [settings],
        audit_logs: auditLogs,
      },
      null,
      2
    ),
    'utf8'
  );

  return {
    rootPath: archiveRoot,
    militaresCount: allMilitares.length,
    pendingDocsCount: pendingDocs.length,
  };
}

function addDirectoryToZip(zipFolder: JSZip, dirPath: string) {
  if (!fs.existsSync(dirPath)) return;
  const entries = fs.readdirSync(dirPath, { withFileTypes: true });
  for (const entry of entries) {
    const full = path.join(dirPath, entry.name);
    if (entry.isDirectory()) {
      const sub = zipFolder.folder(entry.name)!;
      addDirectoryToZip(sub, full);
    } else if (entry.isFile()) {
      zipFolder.file(entry.name, fs.readFileSync(full));
    }
  }
}

export async function buildFullPcArchiveZip(): Promise<Buffer> {
  syncAllLocalArchive();
  const archiveRoot = getPcArchiveRoot();
  const zip = new JSZip();
  const rootZip = zip.folder('GESTÃO ADMINISTRATIVA – PMMT')!;
  addDirectoryToZip(rootZip, archiveRoot);
  return await zip.generateAsync({ type: 'nodebuffer' });
}

export async function buildMilitarDossierZip(militarId: string): Promise<{
  filename: string;
  buffer: Buffer;
} | null> {
  const milDir = syncMilitarLocalArchive(militarId);
  if (!milDir) return null;
  const folderName = path.basename(milDir);
  const zip = new JSZip();
  const milZip = zip.folder(folderName)!;
  addDirectoryToZip(milZip, milDir);
  const buffer = await zip.generateAsync({ type: 'nodebuffer' });
  return {
    filename: `${folderName}.zip`,
    buffer,
  };
}

export interface LocalFileEntry {
  relativePath: string;
  size: number;
  downloadUrl: string;
}

export function listAllLocalArchiveFiles(): LocalFileEntry[] {
  syncAllLocalArchive();
  const archiveRoot = getPcArchiveRoot();
  const entries: LocalFileEntry[] = [];

  function walk(currentDir: string) {
    if (!fs.existsSync(currentDir)) return;
    const items = fs.readdirSync(currentDir, { withFileTypes: true });
    for (const item of items) {
      const full = path.join(currentDir, item.name);
      if (item.isDirectory()) {
        walk(full);
      } else if (item.isFile()) {
        const rel = path.relative(archiveRoot, full).replace(/\\/g, '/');
        const stat = fs.statSync(full);
        entries.push({
          relativePath: rel,
          size: stat.size,
          downloadUrl: `/api/pc-storage/file?path=${encodeURIComponent(rel)}`,
        });
      }
    }
  }

  walk(archiveRoot);
  return entries;
}

export function getLocalArchiveSummary() {
  syncAllLocalArchive();
  const archiveRoot = getPcArchiveRoot();
  const customArchivePath = getCustomArchivePathSetting();

  const totalMilitares = (db.prepare('SELECT COUNT(*) as c FROM militares').get() as { c: number }).c;
  const totalDocuments = (db.prepare('SELECT COUNT(*) as c FROM imported_documents').get() as { c: number }).c;
  const totalExtracts = (db.prepare('SELECT COUNT(*) as c FROM generated_extracts').get() as { c: number }).c;
  const totalRecords = (db.prepare('SELECT COUNT(*) as c FROM alteration_records').get() as { c: number }).c;
  const pendingDocs = (
    db.prepare("SELECT COUNT(*) as c FROM imported_documents WHERE reviewStatus = 'pendente_conferencia'").get() as {
      c: number;
    }
  ).c;

  let totalBytes = 0;
  let totalFiles = 0;
  function countFiles(dir: string) {
    if (!fs.existsSync(dir)) return;
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) countFiles(full);
      else if (entry.isFile()) {
        totalFiles += 1;
        totalBytes += fs.statSync(full).size;
      }
    }
  }
  countFiles(archiveRoot);

  const rootFolders = Object.values(ROOT_FOLDERS).map((name) => {
    const full = path.join(archiveRoot, name);
    const count = fs.existsSync(full) ? fs.readdirSync(full).length : 0;
    return { name, itemCount: count };
  });

  return {
    dataDir: DATA_DIR,
    archiveRoot,
    customArchivePath,
    isCustomArchivePath: Boolean(customArchivePath),
    dbPath: path.resolve(DATA_DIR, 'pmmt.db'),
    totalMilitares,
    totalDocuments,
    totalExtracts,
    totalRecords,
    pendingDocs,
    totalFiles,
    totalBytes,
    rootFolders,
  };
}
