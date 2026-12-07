import 'dotenv/config';
import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import express from 'express';
import multer from 'multer';
import JSZip from 'jszip';
import {
  DATA_DIR,
  EXPORTS_DIR,
  UPLOADS_DIR,
  db,
  normalizeRgPm,
  rgPmMatchKey,
  writeAuditLog,
} from './server/db.ts';
import {
  createToken,
  hashPassword,
  requireAuth,
  requireRole,
  verifyPassword,
  type AuthenticatedRequest,
} from './server/auth.ts';
import { analyzeAlterationDocument, type ParsedSheetResult } from './server/aiParser.ts';
import {
  analyzeVacationLpDocument,
  type VacationDocScope,
} from './server/vacationAiParser.ts';
import { buildClosingText } from './src/lib/closingText.ts';
import { generateExtractFiles } from './server/docGenerator.ts';
import { generateVacationLpFiles } from './server/vacationDocGenerator.ts';
import {
  calculateServiceTime,
  parseBrDate,
  formatDateDDMMYYYY,
} from './src/lib/serviceTime.ts';
import {
  DEFAULT_CERTIFICATE_UNIT_SUFFIX,
  DEFAULT_TERCO_CONSTITUCIONAL_NOTE,
  type AverbacaoRecord,
  type LicensePremiumEnjoyment,
  type LicensePremiumQuinquenio,
  type VacationRecord,
} from './src/types/pmmt.ts';
import {
  buildFullPcArchiveZip,
  buildMilitarDossierZip,
  buildMilitarFolderName,
  getLocalArchiveSummary,
  getPcArchiveRoot,
  listAllLocalArchiveFiles,
  resolveTargetArchiveRoot,
  syncAllLocalArchive,
  syncMilitarLocalArchive,
} from './server/localArchive.ts';
import {
  ALTERATION_CATEGORIES,
  type AlterationRecord,
  type DiscrepancyItem,
  type Militar,
  type SystemSettings,
  type UserRole,
} from './src/types/pmmt.ts';

const PORT = 3000;
const VALID_ROLES = new Set<UserRole>(['administrador', 'operador', 'consulta']);
const VALID_CATEGORIES = new Set<string>(ALTERATION_CATEGORIES.map((c) => c.id));

const ALLOWED_EXTENSIONS = new Set(['.pdf', '.docx', '.doc', '.jpg', '.jpeg', '.png', '.webp', '.txt']);

const storage = multer.diskStorage({
  destination: (_req, _file, cb) => {
    cb(null, UPLOADS_DIR);
  },
  filename: (_req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase();
    const safeExt = ALLOWED_EXTENSIONS.has(ext) ? ext : '.bin';
    cb(null, `${Date.now()}-${randomUUID()}${safeExt}`);
  },
});

const upload = multer({
  storage,
  limits: { fileSize: 25 * 1024 * 1024, files: 20 },
  fileFilter: (_req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase();
    if (!ALLOWED_EXTENSIONS.has(ext)) {
      cb(new Error('Formato não suportado. Envie apenas PDF, DOCX, DOC, JPG ou PNG.'));
      return;
    }
    cb(null, true);
  },
});

function formatTodayPtBr(): string {
  const months = [
    'janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho',
    'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro',
  ];
  const d = new Date();
  return `${d.getDate()} de ${months[d.getMonth()]} de ${d.getFullYear()}`;
}

function getSystemSettings(): SystemSettings {
  const row = db
    .prepare('SELECT * FROM system_settings WHERE id = ?')
    .get('default') as unknown as SystemSettings & { id: string };
  return {
    institutionHeaderLine1: row.institutionHeaderLine1,
    institutionHeaderLine2: row.institutionHeaderLine2,
    institutionHeaderLine3: row.institutionHeaderLine3,
    institutionHeaderLine4: row.institutionHeaderLine4,
    unitLocation: row.unitLocation,
    commanderName: row.commanderName,
    commanderRank: row.commanderRank,
    commanderRgPm: row.commanderRgPm,
    commanderTitle: row.commanderTitle,
    closingTemplate: row.closingTemplate,
    driveParentFolderId: row.driveParentFolderId || '',
    driveParentFolderName: row.driveParentFolderName || '',
    driveMainFolderId: row.driveMainFolderId || '',
    driveCadastrosFolderId: row.driveCadastrosFolderId || '',
    driveFolhasFolderId: row.driveFolhasFolderId || '',
    driveExtratosFolderId: row.driveExtratosFolderId || '',
    drivePendentesFolderId: row.drivePendentesFolderId || '',
    driveArquivoFolderId: row.driveArquivoFolderId || '',
    driveIndexFileId: row.driveIndexFileId || '',
    driveIndexModifiedTime: row.driveIndexModifiedTime || '',
    driveConnectedEmail: row.driveConnectedEmail || '',
    updatedAt: row.updatedAt,
  };
}

function mapMilitarRow(row: Record<string, unknown>): Militar {
  return {
    id: String(row.id),
    rgPm: String(row.rgPm),
    matricula: String(row.matricula || ''),
    fullName: String(row.fullName),
    rank: String(row.rank),
    inclusionDate: String(row.inclusionDate || ''),
    inclusionBulletin: String(row.inclusionBulletin || ''),
    upm: String(row.upm || ''),
    behavior: String(row.behavior || ''),
    functionalStatus: String(row.functionalStatus || 'Ativo'),
    notes: String(row.notes || ''),
    tercoConstitucionalNote: String(row.tercoConstitucionalNote || ''),
    folderId: row.folderId ? String(row.folderId) : null,
    archived: Boolean(row.archived),
    createdAt: String(row.createdAt),
    updatedAt: String(row.updatedAt),
  };
}

function mapRecordRow(row: Record<string, unknown>): AlterationRecord {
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

function computeDiscrepancies(
  militar: Militar,
  detected: {
    detectedName: string;
    detectedRgPm: string;
    detectedRank: string;
    detectedInclusionDate: string;
    detectedBulletin: string;
    detectedUpm: string;
    detectedBehavior: string;
  }
): DiscrepancyItem[] {
  const list: DiscrepancyItem[] = [];
  const norm = (s: string) => s.trim().toLowerCase().replace(/\s+/g, ' ');

  if (detected.detectedRgPm && rgPmMatchKey(detected.detectedRgPm) !== rgPmMatchKey(militar.rgPm)) {
    list.push({
      field: 'rgPm',
      label: 'RG PM',
      cadastroValue: militar.rgPm,
      documentValue: detected.detectedRgPm,
    });
  }
  if (detected.detectedName && norm(detected.detectedName) !== norm(militar.fullName)) {
    list.push({
      field: 'fullName',
      label: 'Nome Completo',
      cadastroValue: militar.fullName,
      documentValue: detected.detectedName,
    });
  }
  if (detected.detectedRank && norm(detected.detectedRank) !== norm(militar.rank)) {
    list.push({
      field: 'rank',
      label: 'Posto/Graduação',
      cadastroValue: militar.rank,
      documentValue: detected.detectedRank,
    });
  }
  if (
    detected.detectedBehavior &&
    militar.behavior &&
    norm(detected.detectedBehavior) !== norm(militar.behavior)
  ) {
    list.push({
      field: 'behavior',
      label: 'Comportamento',
      cadastroValue: militar.behavior,
      documentValue: detected.detectedBehavior,
    });
  }
  if (detected.detectedUpm && militar.upm && norm(detected.detectedUpm) !== norm(militar.upm)) {
    list.push({
      field: 'upm',
      label: 'UPM',
      cadastroValue: militar.upm,
      documentValue: detected.detectedUpm,
    });
  }
  return list;
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '20mb' }));

  // --- AUTHENTICATION & BOOTSTRAP ---
  app.get('/api/auth/status', (_req, res) => {
    const countRow = db.prepare('SELECT COUNT(*) as total FROM users').get() as { total: number };
    res.json({ needsSetup: countRow.total === 0 });
  });

  app.post('/api/auth/setup-admin', (req, res) => {
    const countRow = db.prepare('SELECT COUNT(*) as total FROM users').get() as { total: number };
    if (countRow.total > 0) {
      res.status(403).json({ error: 'O administrador inicial já foi configurado.' });
      return;
    }

    const { username, fullName, rank, rgPm, functionalTitle, password } = req.body as Record<string, string>;
    if (!username?.trim() || !fullName?.trim() || !password || password.length < 6) {
      res.status(400).json({
        error: 'Informe usuário, nome completo e senha com pelo menos 6 caracteres.',
      });
      return;
    }

    const id = randomUUID();
    const now = new Date().toISOString();
    const cleanUser = username.trim().toLowerCase();

    db.prepare(`
      INSERT INTO users (id, username, fullName, rank, rgPm, functionalTitle, role, passwordHash, active, createdAt)
      VALUES (?, ?, ?, ?, ?, ?, 'administrador', ?, 1, ?)
    `).run(
      id,
      cleanUser,
      fullName.trim(),
      (rank || 'Cap PM').trim(),
      (rgPm || '').trim(),
      (functionalTitle || '').trim(),
      hashPassword(password),
      now
    );

    writeAuditLog({
      userId: id,
      userName: fullName.trim(),
      userRole: 'administrador',
      action: 'SETUP_ADMIN',
      entityType: 'user',
      entityId: id,
      details: `Administrador inicial configurado: ${cleanUser}`,
    });

    const token = createToken(id, 'administrador');
    res.status(201).json({
      token,
      user: {
        id,
        username: cleanUser,
        fullName: fullName.trim(),
        rank: (rank || 'Cap PM').trim(),
        rgPm: (rgPm || '').trim(),
        functionalTitle: (functionalTitle || '').trim(),
        role: 'administrador',
        active: true,
        createdAt: now,
      },
    });
  });

  app.post('/api/auth/login', (req, res) => {
    const { username, password } = req.body as Record<string, string>;
    if (!username?.trim() || !password) {
      res.status(400).json({ error: 'Informe usuário e senha.' });
      return;
    }

    const row = db
      .prepare('SELECT * FROM users WHERE username = ?')
      .get(username.trim().toLowerCase()) as
      | {
          id: string;
          username: string;
          fullName: string;
          rank: string;
          rgPm?: string;
          functionalTitle?: string;
          role: UserRole;
          passwordHash: string;
          active: number;
          createdAt: string;
        }
      | undefined;

    if (!row || row.active !== 1 || !verifyPassword(password, row.passwordHash)) {
      res.status(401).json({ error: 'Usuário ou senha inválidos.' });
      return;
    }

    writeAuditLog({
      userId: row.id,
      userName: row.fullName,
      userRole: row.role,
      action: 'LOGIN',
      entityType: 'user',
      entityId: row.id,
      details: 'Acesso ao sistema autenticado.',
    });

    const token = createToken(row.id, row.role);
    res.json({
      token,
      user: {
        id: row.id,
        username: row.username,
        fullName: row.fullName,
        rank: row.rank,
        rgPm: row.rgPm || '',
        functionalTitle: row.functionalTitle || '',
        role: row.role,
        active: Boolean(row.active),
        createdAt: row.createdAt,
      },
    });
  });

  app.get('/api/auth/me', requireAuth, (req: AuthenticatedRequest, res) => {
    res.json({ user: req.user });
  });

  app.patch('/api/auth/me', requireAuth, (req: AuthenticatedRequest, res) => {
    const body = req.body as {
      fullName?: string;
      rank?: string;
      rgPm?: string;
      functionalTitle?: string;
    };
    const current = req.user!;
    const nextFullName = body.fullName !== undefined ? body.fullName.trim() : current.fullName;
    if (!nextFullName) {
      res.status(400).json({ error: 'Informe o nome completo.' });
      return;
    }
    const nextRank = body.rank !== undefined ? body.rank.trim() : current.rank;
    const nextRgPm = body.rgPm !== undefined ? body.rgPm.trim() : current.rgPm || '';
    const nextTitle =
      body.functionalTitle !== undefined ? body.functionalTitle.trim() : current.functionalTitle || '';

    db.prepare(`
      UPDATE users
      SET fullName = ?, rank = ?, rgPm = ?, functionalTitle = ?
      WHERE id = ?
    `).run(nextFullName, nextRank || current.rank, nextRgPm, nextTitle, current.id);

    writeAuditLog({
      userId: current.id,
      userName: nextFullName,
      userRole: current.role,
      action: 'UPDATE_OWN_PROFILE',
      entityType: 'user',
      entityId: current.id,
      details: `Atualizou perfil funcional do usuário conectado (${nextRank} ${nextFullName}).`,
    });

    res.json({
      user: {
        ...current,
        fullName: nextFullName,
        rank: nextRank || current.rank,
        rgPm: nextRgPm,
        functionalTitle: nextTitle,
      },
    });
  });

  // --- USER MANAGEMENT (ADMIN ONLY) ---
  app.get('/api/users', requireAuth, requireRole(['administrador']), (_req, res) => {
    const rows = db
      .prepare('SELECT id, username, fullName, rank, rgPm, functionalTitle, role, active, createdAt FROM users ORDER BY createdAt DESC')
      .all() as Array<Record<string, unknown>>;
    res.json({
      users: rows.map((r) => ({
        ...r,
        rgPm: String(r.rgPm || ''),
        functionalTitle: String(r.functionalTitle || ''),
        active: Boolean(r.active),
      })),
    });
  });

  app.post('/api/users', requireAuth, requireRole(['administrador']), (req: AuthenticatedRequest, res) => {
    const { username, fullName, rank, rgPm, functionalTitle, role, password } = req.body as Record<string, string>;
    if (!username?.trim() || !fullName?.trim() || !password || password.length < 6) {
      res.status(400).json({ error: 'Preencha usuário, nome e senha (mínimo 6 caracteres).' });
      return;
    }
    if (!VALID_ROLES.has(role as UserRole)) {
      res.status(400).json({ error: 'Perfil inválido.' });
      return;
    }

    const cleanUser = username.trim().toLowerCase();
    const existing = db.prepare('SELECT id FROM users WHERE username = ?').get(cleanUser);
    if (existing) {
      res.status(409).json({ error: 'Já existe um usuário com este identificador.' });
      return;
    }

    const id = randomUUID();
    const now = new Date().toISOString();
    db.prepare(`
      INSERT INTO users (id, username, fullName, rank, rgPm, functionalTitle, role, passwordHash, active, createdAt)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, ?)
    `).run(
      id,
      cleanUser,
      fullName.trim(),
      (rank || 'Sd PM').trim(),
      (rgPm || '').trim(),
      (functionalTitle || '').trim(),
      role,
      hashPassword(password),
      now
    );

    writeAuditLog({
      userId: req.user!.id,
      userName: req.user!.fullName,
      userRole: req.user!.role,
      action: 'CREATE_USER',
      entityType: 'user',
      entityId: id,
      details: `Criou usuário ${cleanUser} com perfil ${role}.`,
    });

    res.status(201).json({
      user: {
        id,
        username: cleanUser,
        fullName: fullName.trim(),
        rank: (rank || 'Sd PM').trim(),
        rgPm: (rgPm || '').trim(),
        functionalTitle: (functionalTitle || '').trim(),
        role,
        active: true,
        createdAt: now,
      },
    });
  });

  app.patch('/api/users/:id', requireAuth, requireRole(['administrador']), (req: AuthenticatedRequest, res) => {
    const { id } = req.params;
    const { fullName, rank, rgPm, functionalTitle, role, active, password } = req.body as {
      fullName?: string;
      rank?: string;
      rgPm?: string;
      functionalTitle?: string;
      role?: UserRole;
      active?: boolean;
      password?: string;
    };

    const existing = db.prepare('SELECT * FROM users WHERE id = ?').get(id) as Record<string, unknown> | undefined;
    if (!existing) {
      res.status(404).json({ error: 'Usuário não encontrado.' });
      return;
    }

    if (role && !VALID_ROLES.has(role)) {
      res.status(400).json({ error: 'Perfil inválido.' });
      return;
    }

    const nextHash =
      password && password.length >= 6 ? hashPassword(password) : String(existing.passwordHash);

    db.prepare(`
      UPDATE users
      SET fullName = ?, rank = ?, rgPm = ?, functionalTitle = ?, role = ?, active = ?, passwordHash = ?
      WHERE id = ?
    `).run(
      fullName?.trim() || String(existing.fullName),
      rank?.trim() || String(existing.rank),
      rgPm !== undefined ? rgPm.trim() : String(existing.rgPm || ''),
      functionalTitle !== undefined ? functionalTitle.trim() : String(existing.functionalTitle || ''),
      role || String(existing.role),
      typeof active === 'boolean' ? (active ? 1 : 0) : Number(existing.active),
      nextHash,
      id
    );

    writeAuditLog({
      userId: req.user!.id,
      userName: req.user!.fullName,
      userRole: req.user!.role,
      action: 'UPDATE_USER',
      entityType: 'user',
      entityId: id,
      details: `Atualizou dados/permissões do usuário ${String(existing.username)}.`,
    });

    res.json({ ok: true });
  });

  // --- DASHBOARD ---
  app.get('/api/dashboard', requireAuth, (_req, res) => {
    const totalMilitares = (
      db.prepare('SELECT COUNT(*) as total FROM militares WHERE archived = 0').get() as { total: number }
    ).total;
    const totalDocuments = (
      db.prepare('SELECT COUNT(*) as total FROM imported_documents').get() as { total: number }
    ).total;
    const totalExtracts = (
      db.prepare('SELECT COUNT(*) as total FROM generated_extracts').get() as { total: number }
    ).total;
    const militaresSemAlteracoes = (
      db
        .prepare(`
          SELECT COUNT(*) as total FROM militares m
          WHERE m.archived = 0
          AND NOT EXISTS (SELECT 1 FROM alteration_records r WHERE r.militarId = m.id)
        `)
        .get() as { total: number }
    ).total;
    const militaresComElogios = (
      db
        .prepare(`
          SELECT COUNT(DISTINCT r.militarId) as total
          FROM alteration_records r
          JOIN militares m ON m.id = r.militarId
          WHERE m.archived = 0 AND r.category = 'elogio'
        `)
        .get() as { total: number }
    ).total;
    const militaresComPunicoes = (
      db
        .prepare(`
          SELECT COUNT(DISTINCT r.militarId) as total
          FROM alteration_records r
          JOIN militares m ON m.id = r.militarId
          WHERE m.archived = 0 AND r.category = 'punicao' AND r.procedureStatus = 'punicao_aplicada'
        `)
        .get() as { total: number }
    ).total;
    const documentosPendentes = (
      db
        .prepare("SELECT COUNT(*) as total FROM imported_documents WHERE reviewStatus = 'pendente_conferencia'")
        .get() as { total: number }
    ).total;

    const recentLogs = db
      .prepare('SELECT * FROM audit_logs ORDER BY createdAt DESC LIMIT 12')
      .all();

    res.json({
      stats: {
        totalMilitares,
        totalDocuments,
        totalExtracts,
        militaresSemAlteracoes,
        militaresComElogios,
        militaresComPunicoes,
        documentosPendentes,
      },
      recentLogs,
    });
  });

  // --- FOLDERS ---
  app.get('/api/folders', requireAuth, (_req, res) => {
    const folders = db
      .prepare('SELECT * FROM folders ORDER BY sortOrder ASC, name ASC')
      .all() as Array<Record<string, unknown>>;

    const counts = db
      .prepare('SELECT folderId, COUNT(*) as total FROM militares WHERE archived = 0 GROUP BY folderId')
      .all() as Array<{ folderId: string | null; total: number }>;

    const countMap = new Map<string, number>();
    for (const c of counts) {
      if (c.folderId) countMap.set(c.folderId, c.total);
    }

    res.json({
      folders: folders.map((f) => ({
        id: String(f.id),
        name: String(f.name),
        parentId: f.parentId ? String(f.parentId) : null,
        archived: Boolean(f.archived),
        sortOrder: Number(f.sortOrder),
        createdAt: String(f.createdAt),
        militarCount: countMap.get(String(f.id)) ?? 0,
      })),
    });
  });

  app.post('/api/folders', requireAuth, requireRole(['administrador', 'operador']), (req: AuthenticatedRequest, res) => {
    const { name, parentId } = req.body as { name?: string; parentId?: string | null };
    if (!name?.trim()) {
      res.status(400).json({ error: 'Informe o nome da pasta.' });
      return;
    }

    if (parentId) {
      const parent = db.prepare('SELECT id FROM folders WHERE id = ?').get(parentId);
      if (!parent) {
        res.status(404).json({ error: 'Pasta pai não encontrada.' });
        return;
      }
    }

    const id = randomUUID();
    const now = new Date().toISOString();
    db.prepare(
      'INSERT INTO folders (id, name, parentId, archived, sortOrder, createdAt) VALUES (?, ?, ?, 0, 99, ?)'
    ).run(id, name.trim(), parentId || null, now);

    writeAuditLog({
      userId: req.user!.id,
      userName: req.user!.fullName,
      userRole: req.user!.role,
      action: 'CREATE_FOLDER',
      entityType: 'folder',
      entityId: id,
      details: `Criou a pasta "${name.trim()}".`,
    });

    res.status(201).json({
      folder: {
        id,
        name: name.trim(),
        parentId: parentId || null,
        archived: false,
        sortOrder: 99,
        createdAt: now,
        militarCount: 0,
      },
    });
  });

  app.patch('/api/folders/:id', requireAuth, requireRole(['administrador', 'operador']), (req: AuthenticatedRequest, res) => {
    const { id } = req.params;
    const { name, parentId, archived } = req.body as {
      name?: string;
      parentId?: string | null;
      archived?: boolean;
    };

    const existing = db.prepare('SELECT * FROM folders WHERE id = ?').get(id) as Record<string, unknown> | undefined;
    if (!existing) {
      res.status(404).json({ error: 'Pasta não encontrada.' });
      return;
    }
    if (parentId === id) {
      res.status(400).json({ error: 'Uma pasta não pode ser movida para dentro de si mesma.' });
      return;
    }

    db.prepare('UPDATE folders SET name = ?, parentId = ?, archived = ? WHERE id = ?').run(
      name?.trim() || String(existing.name),
      parentId !== undefined ? parentId : (existing.parentId as string | null),
      typeof archived === 'boolean' ? (archived ? 1 : 0) : Number(existing.archived),
      id
    );

    writeAuditLog({
      userId: req.user!.id,
      userName: req.user!.fullName,
      userRole: req.user!.role,
      action: 'UPDATE_FOLDER',
      entityType: 'folder',
      entityId: id,
      details: `Atualizou a pasta "${name?.trim() || String(existing.name)}".`,
    });

    res.json({ ok: true });
  });

  // --- MILITARES ---
  app.get('/api/militares', requireAuth, (req, res) => {
    const q = String(req.query.q || '').trim().toLowerCase();
    const folderId = String(req.query.folderId || '').trim();
    const rank = String(req.query.rank || '').trim();
    const filter = String(req.query.filter || '').trim();
    const includeArchived = req.query.archived === '1';

    const rows = db
      .prepare('SELECT * FROM militares ORDER BY fullName ASC')
      .all() as Array<Record<string, unknown>>;

    const recordStats = db
      .prepare(`
        SELECT militarId,
          COUNT(*) as totalRecords,
          SUM(CASE WHEN category = 'elogio' THEN 1 ELSE 0 END) as elogiosCount,
          SUM(CASE WHEN category = 'punicao' AND procedureStatus = 'punicao_aplicada' THEN 1 ELSE 0 END) as punicoesCount,
          SUM(CASE WHEN needsReview = 1 OR verified = 0 THEN 1 ELSE 0 END) as pendingReviewCount
        FROM alteration_records
        GROUP BY militarId
      `)
      .all() as Array<{
      militarId: string;
      totalRecords: number;
      elogiosCount: number;
      punicoesCount: number;
      pendingReviewCount: number;
    }>;

    const docCounts = db
      .prepare('SELECT militarId, COUNT(*) as total FROM imported_documents WHERE militarId IS NOT NULL GROUP BY militarId')
      .all() as Array<{ militarId: string; total: number }>;

    const extractCounts = db
      .prepare('SELECT militarId, COUNT(*) as total FROM generated_extracts GROUP BY militarId')
      .all() as Array<{ militarId: string; total: number }>;

    const statsMap = new Map(recordStats.map((s) => [s.militarId, s]));
    const docMap = new Map(docCounts.map((d) => [d.militarId, d.total]));
    const extMap = new Map(extractCounts.map((e) => [e.militarId, e.total]));

    const enriched = rows
      .map((r) => {
        const m = mapMilitarRow(r);
        const st = statsMap.get(m.id);
        return {
          ...m,
          totalRecords: st?.totalRecords ?? 0,
          elogiosCount: st?.elogiosCount ?? 0,
          punicoesCount: st?.punicoesCount ?? 0,
          pendingReviewCount: st?.pendingReviewCount ?? 0,
          documentsCount: docMap.get(m.id) ?? 0,
          extractsCount: extMap.get(m.id) ?? 0,
        };
      })
      .filter((m) => {
        if (!includeArchived && m.archived) return false;
        if (includeArchived && !m.archived) return false;
        if (folderId && m.folderId !== folderId) return false;
        if (rank && m.rank !== rank) return false;
        if (filter === 'sem_alteracoes' && m.totalRecords > 0) return false;
        if (filter === 'com_elogios' && m.elogiosCount === 0) return false;
        if (filter === 'com_punicoes' && m.punicoesCount === 0) return false;
        if (q) {
          const hay = `${m.fullName} ${m.rgPm} ${m.rank} ${m.upm}`.toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      });

    res.json({ militares: enriched });
  });

  app.get('/api/militares/:id', requireAuth, (req, res) => {
    const { id } = req.params;
    const row = db.prepare('SELECT * FROM militares WHERE id = ?').get(id) as Record<string, unknown> | undefined;
    if (!row) {
      res.status(404).json({ error: 'Militar não encontrado.' });
      return;
    }

    const militar = mapMilitarRow(row);
    const records = (
      db
        .prepare('SELECT * FROM alteration_records WHERE militarId = ? ORDER BY year ASC, month ASC, publicationDate ASC')
        .all(id) as Array<Record<string, unknown>>
    ).map(mapRecordRow);

    const documents = (
      db
        .prepare('SELECT * FROM imported_documents WHERE militarId = ? ORDER BY createdAt DESC')
        .all(id) as Array<Record<string, unknown>>
    ).map((d) => ({
      ...d,
      yearsWithNoAlterations: JSON.parse(String(d.yearsWithNoAlterationsJson || '[]')),
      discrepancies: JSON.parse(String(d.discrepanciesJson || '[]')),
    }));

    const extracts = db
      .prepare('SELECT * FROM generated_extracts WHERE militarId = ? ORDER BY createdAt DESC')
      .all(id);

    const logs = db
      .prepare('SELECT * FROM audit_logs WHERE militarId = ? ORDER BY createdAt DESC LIMIT 50')
      .all(id);

    res.json({ militar, records, documents, extracts, logs });
  });

  app.post('/api/militares', requireAuth, requireRole(['administrador', 'operador']), async (req: AuthenticatedRequest, res) => {
    const body = req.body as Record<string, string | null>;
    const fullName = String(body.fullName || '').trim();
    const rank = String(body.rank || '').trim();
    const rgPmRaw = String(body.rgPm || '').trim();
    const rgNorm = normalizeRgPm(rgPmRaw);

    const rgMatch = rgPmMatchKey(rgPmRaw);

    if (!fullName || !rank || !rgNorm) {
      res.status(400).json({ error: 'Nome completo, Posto/Graduação e RG PM são obrigatórios.' });
      return;
    }

    const allMilitares = db.prepare('SELECT id, rgPm, fullName FROM militares').all() as Array<{
      id: string;
      rgPm: string;
      fullName: string;
    }>;
    const dup = allMilitares.find((m) => rgPmMatchKey(m.rgPm) === rgMatch);
    if (dup) {
      res.status(409).json({
        error: `Já existe um militar cadastrado com o RG PM ${rgPmRaw} (${dup.fullName}). O RG PM é único para evitar duplicidades.`,
      });
      return;
    }

    const id = randomUUID();
    const now = new Date().toISOString();
    db.prepare(`
      INSERT INTO militares (
        id, rgPm, matricula, fullName, rank, inclusionDate, inclusionBulletin,
        upm, behavior, functionalStatus, notes, tercoConstitucionalNote, folderId, archived, createdAt, updatedAt
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?)
    `).run(
      id,
      rgPmRaw,
      String(body.matricula || '').trim(),
      fullName,
      rank,
      String(body.inclusionDate || '').trim(),
      String(body.inclusionBulletin || '').trim(),
      String(body.upm || '').trim(),
      String(body.behavior || 'Bom').trim(),
      String(body.functionalStatus || 'Ativo').trim(),
      String(body.notes || '').trim(),
      String(body.tercoConstitucionalNote || '').trim(),
      body.folderId || null,
      now,
      now
    );

    writeAuditLog({
      userId: req.user!.id,
      userName: req.user!.fullName,
      userRole: req.user!.role,
      militarId: id,
      action: 'CREATE_MILITAR',
      entityType: 'militar',
      entityId: id,
      details: `Cadastrou ${rank} ${fullName} (RG PM ${rgPmRaw}).`,
    });

    try {
      syncMilitarLocalArchive(id);
    } catch {
      // keep militar created even if local mirror fails
    }

    const created = db.prepare('SELECT * FROM militares WHERE id = ?').get(id) as Record<string, unknown>;
    res.status(201).json({
      militar: mapMilitarRow(created),
    });
  });

  app.patch('/api/militares/:id', requireAuth, requireRole(['administrador', 'operador']), async (req: AuthenticatedRequest, res) => {
    const { id } = req.params;
    const existing = db.prepare('SELECT * FROM militares WHERE id = ?').get(id) as Record<string, unknown> | undefined;
    if (!existing) {
      res.status(404).json({ error: 'Militar não encontrado.' });
      return;
    }

    const body = req.body as Record<string, unknown>;
    const nextRg = body.rgPm !== undefined ? String(body.rgPm).trim() : String(existing.rgPm);
    if (!nextRg) {
      res.status(400).json({ error: 'RG PM não pode ficar vazio.' });
      return;
    }

    const nextMatch = rgPmMatchKey(nextRg);
    const others = db.prepare('SELECT id, rgPm FROM militares WHERE id != ?').all(id) as Array<{
      id: string;
      rgPm: string;
    }>;
    if (others.some((o) => rgPmMatchKey(o.rgPm) === nextMatch)) {
      res.status(409).json({ error: 'Outro militar já utiliza este RG PM.' });
      return;
    }

    const now = new Date().toISOString();
    db.prepare(`
      UPDATE militares SET
        rgPm = ?, matricula = ?, fullName = ?, rank = ?, inclusionDate = ?, inclusionBulletin = ?,
        upm = ?, behavior = ?, functionalStatus = ?, notes = ?, tercoConstitucionalNote = ?, folderId = ?, archived = ?, updatedAt = ?
      WHERE id = ?
    `).run(
      nextRg,
      body.matricula !== undefined ? String(body.matricula).trim() : String(existing.matricula || ''),
      body.fullName !== undefined ? String(body.fullName).trim() : String(existing.fullName),
      body.rank !== undefined ? String(body.rank).trim() : String(existing.rank),
      body.inclusionDate !== undefined ? String(body.inclusionDate).trim() : String(existing.inclusionDate),
      body.inclusionBulletin !== undefined ? String(body.inclusionBulletin).trim() : String(existing.inclusionBulletin),
      body.upm !== undefined ? String(body.upm).trim() : String(existing.upm),
      body.behavior !== undefined ? String(body.behavior).trim() : String(existing.behavior),
      body.functionalStatus !== undefined ? String(body.functionalStatus).trim() : String(existing.functionalStatus),
      body.notes !== undefined ? String(body.notes).trim() : String(existing.notes),
      body.tercoConstitucionalNote !== undefined
        ? String(body.tercoConstitucionalNote).trim()
        : String(existing.tercoConstitucionalNote || ''),
      body.folderId !== undefined ? (body.folderId ? String(body.folderId) : null) : (existing.folderId as string | null),
      typeof body.archived === 'boolean' ? (body.archived ? 1 : 0) : Number(existing.archived),
      now,
      id
    );

    writeAuditLog({
      userId: req.user!.id,
      userName: req.user!.fullName,
      userRole: req.user!.role,
      militarId: id,
      action: 'UPDATE_MILITAR',
      entityType: 'militar',
      entityId: id,
      details: `Atualizou ficha/pasta de ${String(body.fullName || existing.fullName)} (RG PM ${nextRg}).`,
    });

    try {
      syncMilitarLocalArchive(id);
    } catch {
      // non-blocking
    }

    const updated = db.prepare('SELECT * FROM militares WHERE id = ?').get(id) as Record<string, unknown>;
    res.json({
      militar: mapMilitarRow(updated),
    });
  });

  // --- DOCUMENTS & AI/OCR IMPORT ---
  app.get('/api/documents', requireAuth, (req, res) => {
    const reviewStatus = String(req.query.reviewStatus || '').trim();
    const militarId = String(req.query.militarId || '').trim();

    const rows = db
      .prepare(`
        SELECT d.*, m.fullName as militarName, m.rgPm as militarRgPm, m.rank as militarRank
        FROM imported_documents d
        LEFT JOIN militares m ON m.id = d.militarId
        ORDER BY d.createdAt DESC
      `)
      .all() as Array<Record<string, unknown>>;

    const filtered = rows
      .filter((r) => {
        if (reviewStatus && r.reviewStatus !== reviewStatus) return false;
        if (militarId && r.militarId !== militarId) return false;
        return true;
      })
      .map((d) => ({
        ...d,
        yearsWithNoAlterations: JSON.parse(String(d.yearsWithNoAlterationsJson || '[]')),
        discrepancies: JSON.parse(String(d.discrepanciesJson || '[]')),
      }));

    res.json({ documents: filtered });
  });

  type DocType = 'extrato_base' | 'folha_alteracao' | 'nova_publicacao';

  function normalizeDocumentType(raw: unknown): DocType {
    if (raw === 'extrato_base' || raw === 'nova_publicacao') return raw;
    return 'folha_alteracao';
  }

  function stripAccentsLower(raw: string): string {
    return String(raw || '')
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '');
  }

  function normalizeRecordBodyForDedup(fullText: string): string {
    const clean = stripAccentsLower(fullText)
      .replace(/^(janeiro|fevereiro|marco|abril|maio|junho|julho|agosto|setembro|outubro|novembro|dezembro)\s*\/\s*\d{4}\s*:\s*/i, '')
      .replace(/^pelo\s+mesmo\s+(?:bcg|bge|bg|bi|boletim)[^:]*:\s*/i, '')
      .replace(/[^a-z0-9]+/g, ' ')
      .trim();
    return clean;
  }

  function extractBulletinMatchKey(bulletin: string): string {
    const clean = stripAccentsLower(bulletin);
    const m = clean.match(/(\d{1,5})(?:\s*[-/]\s*(\d{2,4}))?/);
    if (!m) return '';
    const num = String(Number(m[1]));
    const yr = m[2] ? `/${m[2].slice(-2)}` : '';
    return `${num}${yr}`;
  }

  function computeTokenOverlap(a: string, b: string): number {
    const tokensA = new Set(a.split(' ').filter((t) => t.length >= 3));
    const tokensB = new Set(b.split(' ').filter((t) => t.length >= 3));
    if (tokensA.size === 0 || tokensB.size === 0) return 0;
    let common = 0;
    for (const t of tokensA) {
      if (tokensB.has(t)) common += 1;
    }
    return common / Math.min(tokensA.size, tokensB.size);
  }

  function autoFillMilitarFromParsed(
    militar: Militar,
    parsed: ParsedSheetResult,
    options: {
      overwriteExisting: boolean;
      documentType?: DocType;
      user: NonNullable<AuthenticatedRequest['user']>;
    }
  ): { militar: Militar; updatedFields: string[] } {
    const updatedFields: string[] = [];
    const norm = (s: string) => s.trim().toLowerCase().replace(/\s+/g, ' ');
    const isIncremental = options.documentType === 'nova_publicacao';
    const allowOverwriteIdentity = options.overwriteExisting && !isIncremental;

    let nextFullName = militar.fullName;
    let nextRank = militar.rank;
    let nextInclusionDate = militar.inclusionDate;
    let nextInclusionBulletin = militar.inclusionBulletin;
    let nextUpm = militar.upm;
    let nextBehavior = militar.behavior;

    if (
      parsed.detectedName &&
      (!militar.fullName.trim() ||
        (allowOverwriteIdentity && norm(parsed.detectedName) !== norm(militar.fullName)))
    ) {
      nextFullName = parsed.detectedName.trim();
      updatedFields.push('Nome Completo');
    }

    if (
      parsed.detectedRank &&
      (!militar.rank.trim() ||
        (options.overwriteExisting && norm(parsed.detectedRank) !== norm(militar.rank)))
    ) {
      nextRank = parsed.detectedRank.trim();
      updatedFields.push('Posto/Graduação');
    }

    if (
      parsed.detectedInclusionDate &&
      (!militar.inclusionDate.trim() ||
        (allowOverwriteIdentity && norm(parsed.detectedInclusionDate) !== norm(militar.inclusionDate)))
    ) {
      nextInclusionDate = parsed.detectedInclusionDate.trim();
      updatedFields.push('Data de Inclusão');
    }

    if (
      parsed.detectedBulletin &&
      (!militar.inclusionBulletin.trim() ||
        (allowOverwriteIdentity && norm(parsed.detectedBulletin) !== norm(militar.inclusionBulletin)))
    ) {
      nextInclusionBulletin = parsed.detectedBulletin.trim();
      updatedFields.push('BGE/BCG de Inclusão');
    }

    if (
      parsed.detectedUpm &&
      (!militar.upm.trim() ||
        (options.overwriteExisting && norm(parsed.detectedUpm) !== norm(militar.upm)))
    ) {
      nextUpm = parsed.detectedUpm.trim();
      updatedFields.push('UPM');
    }

    const behaviorIsDefault = !militar.behavior.trim() || militar.behavior === 'Não Informado';
    if (
      parsed.detectedBehavior &&
      (behaviorIsDefault ||
        (options.overwriteExisting && norm(parsed.detectedBehavior) !== norm(militar.behavior)))
    ) {
      nextBehavior = parsed.detectedBehavior.trim();
      updatedFields.push('Comportamento');
    }

    if (updatedFields.length === 0) {
      return { militar, updatedFields };
    }

    const now = new Date().toISOString();
    db.prepare(`
      UPDATE militares SET
        fullName = ?, rank = ?, inclusionDate = ?, inclusionBulletin = ?,
        upm = ?, behavior = ?, updatedAt = ?
      WHERE id = ?
    `).run(
      nextFullName,
      nextRank,
      nextInclusionDate,
      nextInclusionBulletin,
      nextUpm,
      nextBehavior,
      now,
      militar.id
    );

    writeAuditLog({
      userId: options.user.id,
      userName: options.user.fullName,
      userRole: options.user.role,
      militarId: militar.id,
      action: 'AUTO_FILL_MILITAR',
      entityType: 'militar',
      entityId: militar.id,
      details: `IA preencheu automaticamente (${updatedFields.join(', ')}) a partir da Folha de Alterações.`,
    });

    const refreshed = mapMilitarRow(
      db.prepare('SELECT * FROM militares WHERE id = ?').get(militar.id) as Record<string, unknown>
    );
    return { militar: refreshed, updatedFields };
  }

  function insertParsedRecordsForDocument(params: {
    militarId: string;
    documentId: string;
    parsed: ParsedSheetResult;
    replaceExistingForDoc?: boolean;
    markVerified?: boolean;
  }) {
    const now = new Date().toISOString();
    if (params.replaceExistingForDoc) {
      db.prepare('DELETE FROM alteration_records WHERE documentId = ?').run(params.documentId);
    }

    const existingRows = db
      .prepare(
        'SELECT category, year, month, bulletinNumber, fullText FROM alteration_records WHERE militarId = ?'
      )
      .all(params.militarId) as Array<{
      category: string;
      year: number;
      month: number;
      bulletinNumber: string;
      fullText: string;
    }>;

    const existingSignatures = existingRows.map((r) => ({
      category: r.category,
      year: Number(r.year),
      month: Number(r.month),
      bulletinKey: extractBulletinMatchKey(r.bulletinNumber || ''),
      normBody: normalizeRecordBodyForDedup(r.fullText || ''),
      rawExact: stripAccentsLower(r.fullText || '').replace(/\s+/g, ' ').trim(),
    }));

    const isDuplicateOfExisting = (rec: ParsedSheetResult['records'][number]) => {
      const candRawExact = stripAccentsLower(rec.fullText || '').replace(/\s+/g, ' ').trim();
      const candNormBody = normalizeRecordBodyForDedup(rec.fullText || '');
      const candBulletinKey = extractBulletinMatchKey(rec.bulletinNumber || rec.publicationSource || '');

      for (const ex of existingSignatures) {
        if (ex.category !== rec.category || ex.year !== rec.year) continue;
        if (candRawExact && ex.rawExact === candRawExact) return true;
        if (candNormBody && ex.normBody === candNormBody) return true;

        if (candNormBody.length >= 40 && ex.normBody.length >= 40) {
          const sameLead = candNormBody.slice(0, 70) === ex.normBody.slice(0, 70);
          if (sameLead) return true;
        }

        if (candNormBody && ex.normBody) {
          const overlap = computeTokenOverlap(candNormBody, ex.normBody);
          if (overlap >= 0.9) return true;
          if (
            candBulletinKey &&
            ex.bulletinKey &&
            candBulletinKey === ex.bulletinKey &&
            overlap >= 0.65
          ) {
            return true;
          }
        }
      }
      return false;
    };

    const insertRec = db.prepare(`
      INSERT INTO alteration_records (
        id, militarId, documentId, category, year, month,
        publicationDate, bulletinNumber, recordType, nature, sanction,
        procedureStatus, elogioScope, fullText, publicationSource,
        needsReview, reviewReason, verified, createdAt, updatedAt
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    let createdCount = 0;
    let skippedDuplicates = 0;
    let elogios = 0;
    let punicoes = 0;
    let outras = 0;
    const addedRecordsPreview: Array<{
      category: string;
      year: number;
      month: number;
      publicationDate: string;
      bulletinNumber: string;
      recordType: string;
      sanction: string;
      procedureStatus: string;
      elogioScope: string;
      fullText: string;
    }> = [];

    for (const rec of params.parsed.records) {
      if (isDuplicateOfExisting(rec)) {
        skippedDuplicates += 1;
        continue;
      }

      const recNeedsReview = params.markVerified
        ? false
        : Boolean(rec.needsReview || params.parsed.hasDoubtOrIncompleteOcr);
      const recVerified = params.markVerified && !recNeedsReview ? 1 : 0;

      existingSignatures.push({
        category: rec.category,
        year: rec.year,
        month: rec.month,
        bulletinKey: extractBulletinMatchKey(rec.bulletinNumber || rec.publicationSource || ''),
        normBody: normalizeRecordBodyForDedup(rec.fullText || ''),
        rawExact: stripAccentsLower(rec.fullText || '').replace(/\s+/g, ' ').trim(),
      });

      insertRec.run(
        randomUUID(),
        params.militarId,
        params.documentId,
        rec.category,
        rec.year,
        rec.month,
        rec.publicationDate,
        rec.bulletinNumber,
        rec.recordType,
        rec.nature,
        rec.sanction,
        rec.procedureStatus,
        rec.elogioScope,
        rec.fullText,
        rec.publicationSource,
        recNeedsReview ? 1 : 0,
        rec.reviewReason ||
          (params.parsed.hasDoubtOrIncompleteOcr ? 'Documento sinalizado com dúvida de OCR.' : ''),
        recVerified,
        now,
        now
      );
      createdCount += 1;
      if (rec.category === 'elogio') elogios += 1;
      else if (rec.category === 'punicao') punicoes += 1;
      else outras += 1;

      addedRecordsPreview.push({
        category: rec.category,
        year: rec.year,
        month: rec.month,
        publicationDate: rec.publicationDate,
        bulletinNumber: rec.bulletinNumber,
        recordType: rec.recordType,
        sanction: rec.sanction,
        procedureStatus: rec.procedureStatus,
        elogioScope: rec.elogioScope,
        fullText: rec.fullText,
      });
    }

    return {
      createdCount,
      skippedDuplicates,
      breakdown: { elogios, punicoes, outras },
      addedRecordsPreview,
    };
  }

  async function processImportedFile(params: {
    filePath: string;
    originalFilename: string;
    mimeType: string;
    fileSize: number;
    targetMilitarId: string | null;
    documentType?: DocType;
    autoCreateMilitar: boolean;
    autoFillMilitar: boolean;
    overwriteExistingFields: boolean;
    forceLink?: boolean;
    user: NonNullable<AuthenticatedRequest['user']>;
    allMilitares: Militar[];
  }) {
    const docId = randomUUID();
    const now = new Date().toISOString();
    const documentType = normalizeDocumentType(params.documentType);

    try {
      const parsed = await analyzeAlterationDocument({
        filePath: params.filePath,
        mimeType: params.mimeType,
        originalFilename: params.originalFilename,
        documentType,
      });

      let matchedMilitar: Militar | undefined;
      let militarAutoCreated = false;
      if (params.targetMilitarId) {
        matchedMilitar = params.allMilitares.find((m) => m.id === params.targetMilitarId);
      }

      if (!matchedMilitar && parsed.detectedRgPm) {
        const detKey = rgPmMatchKey(parsed.detectedRgPm);
        if (detKey) {
          matchedMilitar = params.allMilitares.find((m) => rgPmMatchKey(m.rgPm) === detKey);
        }
      }

      if (!matchedMilitar && params.autoCreateMilitar && parsed.detectedRgPm && parsed.detectedName) {
        const newId = randomUUID();
        db.prepare(`
          INSERT INTO militares (
            id, rgPm, fullName, rank, inclusionDate, inclusionBulletin,
            upm, behavior, functionalStatus, notes, folderId, archived, createdAt, updatedAt
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'Ativo', ?, NULL, 0, ?, ?)
        `).run(
          newId,
          parsed.detectedRgPm,
          parsed.detectedName,
          parsed.detectedRank || 'Sd PM',
          parsed.detectedInclusionDate,
          parsed.detectedBulletin,
          parsed.detectedUpm,
          parsed.detectedBehavior || 'Bom',
          documentType === 'extrato_base'
            ? 'Cadastro e base inicial criados automaticamente pela IA a partir de Extrato Antigo.'
            : 'Cadastro criado e preenchido automaticamente pela IA na importação da Folha de Alterações.',
          now,
          now
        );
        matchedMilitar = mapMilitarRow(
          db.prepare('SELECT * FROM militares WHERE id = ?').get(newId) as Record<string, unknown>
        );
        params.allMilitares.push(matchedMilitar);
        militarAutoCreated = true;
      }

      const rgDiverges = Boolean(
        matchedMilitar &&
          parsed.detectedRgPm &&
          rgPmMatchKey(parsed.detectedRgPm) !== rgPmMatchKey(matchedMilitar.rgPm)
      );
      const canApplyToMatched = Boolean(matchedMilitar && (!rgDiverges || params.forceLink));

      let updatedFields: string[] = [];
      if (matchedMilitar && canApplyToMatched && params.autoFillMilitar && !militarAutoCreated) {
        const fillRes = autoFillMilitarFromParsed(matchedMilitar, parsed, {
          overwriteExisting: params.overwriteExistingFields,
          documentType,
          user: params.user,
        });
        matchedMilitar = fillRes.militar;
        updatedFields = fillRes.updatedFields;
        const idx = params.allMilitares.findIndex((m) => m.id === matchedMilitar!.id);
        if (idx >= 0) params.allMilitares[idx] = matchedMilitar;
      }

      const discrepancies = matchedMilitar ? computeDiscrepancies(matchedMilitar, parsed) : [];

      const hasIssues =
        !matchedMilitar ||
        (rgDiverges && !params.forceLink) ||
        parsed.hasDoubtOrIncompleteOcr ||
        discrepancies.length > 0 ||
        parsed.records.some((r) => r.needsReview);

      const isVerifiedBase = documentType === 'extrato_base' && !hasIssues;
      const reviewStatus = isVerifiedBase ? 'conferido' : 'pendente_conferencia';

      db.prepare(`
        INSERT INTO imported_documents (
          id, militarId, originalFilename, mimeType, fileSize, storedPath, documentType,
          extractedText, detectedName, detectedRgPm, detectedRank,
          detectedInclusionDate, detectedBulletin, detectedUpm, detectedBehavior,
          yearsWithNoAlterationsJson, discrepanciesJson, aiNotes,
          reviewStatus, reviewNotes, uploadedBy, createdAt, updatedAt
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(
        docId,
        matchedMilitar?.id ?? null,
        params.originalFilename,
        params.mimeType,
        params.fileSize,
        path.basename(params.filePath),
        documentType,
        parsed.extractedFullText,
        parsed.detectedName,
        parsed.detectedRgPm,
        parsed.detectedRank,
        parsed.detectedInclusionDate,
        parsed.detectedBulletin,
        parsed.detectedUpm,
        parsed.detectedBehavior,
        JSON.stringify(parsed.yearsWithNoAlterations),
        JSON.stringify(discrepancies),
        parsed.aiNotes,
        reviewStatus,
        isVerifiedBase
          ? 'Extrato antigo importado e validado como base permanente do militar.'
          : hasIssues
            ? 'Encaminhado para conferência humana (RG PM divergente, militar não identificado ou dúvida OCR).'
            : documentType === 'nova_publicacao'
              ? 'Atualização incremental extraída pela IA. Aguardando confirmação final do operador.'
              : 'Dados e alterações extraídos pela IA. Aguardando confirmação final do operador.',
        params.user.fullName,
        now,
        now
      );

      let createdCount = 0;
      let skippedDuplicates = 0;
      let recordsBreakdown = { elogios: 0, punicoes: 0, outras: 0 };
      let addedRecordsPreview: Array<Record<string, unknown>> = [];
      if (matchedMilitar && canApplyToMatched) {
        const inserted = insertParsedRecordsForDocument({
          militarId: matchedMilitar.id,
          documentId: docId,
          parsed,
          markVerified: isVerifiedBase,
        });
        createdCount = inserted.createdCount;
        skippedDuplicates = inserted.skippedDuplicates;
        recordsBreakdown = inserted.breakdown;
        addedRecordsPreview = inserted.addedRecordsPreview;
      }

      try {
        if (matchedMilitar) {
          syncMilitarLocalArchive(matchedMilitar.id);
        } else {
          syncAllLocalArchive();
        }
      } catch {
        // non-blocking local mirror
      }

      const typeLabel =
        documentType === 'extrato_base'
          ? 'Extrato Antigo (Base)'
          : documentType === 'nova_publicacao'
            ? 'Atualização Incremental'
            : 'Folha de Alterações';

      writeAuditLog({
        userId: params.user.id,
        userName: params.user.fullName,
        userRole: params.user.role,
        militarId: matchedMilitar?.id ?? null,
        action: 'IMPORT_DOCUMENT',
        entityType: 'document',
        entityId: docId,
        details: `Importou ${typeLabel} "${params.originalFilename}" (+${createdCount} registro(s), ${skippedDuplicates} já existentes na base${updatedFields.length ? `, campos atualizados: ${updatedFields.join(', ')}` : ''}).`,
      });

      const recordsPreview = parsed.records.map((r) => ({
        category: r.category,
        year: r.year,
        month: r.month,
        publicationDate: r.publicationDate,
        bulletinNumber: r.bulletinNumber,
        recordType: r.recordType,
        sanction: r.sanction,
        procedureStatus: r.procedureStatus,
        elogioScope: r.elogioScope,
        fullText: r.fullText,
      }));

      return {
        documentId: docId,
        documentType,
        filename: params.originalFilename,
        militarId: matchedMilitar?.id ?? null,
        militarName: matchedMilitar?.fullName ?? null,
        militarRank: matchedMilitar?.rank ?? null,
        militarRgPm: matchedMilitar?.rgPm ?? null,
        militarAutoCreated,
        updatedFields,
        recordsCreated: createdCount,
        skippedDuplicates,
        recordsBreakdown,
        recordsPreview,
        addedRecordsPreview,
        yearsWithNoAlterations: parsed.yearsWithNoAlterations,
        detected: {
          name: parsed.detectedName,
          rgPm: parsed.detectedRgPm,
          rank: parsed.detectedRank,
          inclusionDate: parsed.detectedInclusionDate,
          bulletin: parsed.detectedBulletin,
          upm: parsed.detectedUpm,
          behavior: parsed.detectedBehavior,
        },
        aiNotes: parsed.aiNotes,
        discrepanciesCount: discrepancies.length,
        rgDiverges,
        reviewStatus,
        filedInPendentes: Boolean(!matchedMilitar || (rgDiverges && !params.forceLink)),
      };
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Erro desconhecido ao processar documento.';

      db.prepare(`
        INSERT INTO imported_documents (
          id, militarId, originalFilename, mimeType, fileSize, storedPath, documentType,
          extractedText, aiNotes, reviewStatus, reviewNotes, uploadedBy,
          createdAt, updatedAt
        ) VALUES (?, ?, ?, ?, ?, ?, ?, '', ?, 'pendente_conferencia', ?, ?, ?, ?)
      `).run(
        docId,
        params.targetMilitarId,
        params.originalFilename,
        params.mimeType,
        params.fileSize,
        path.basename(params.filePath),
        documentType,
        msg,
        'Falha na leitura automática. Necessária conferência humana manual ou reprocessamento.',
        params.user.fullName,
        now,
        now
      );

      try {
        syncAllLocalArchive();
      } catch {
        // non-blocking
      }

      return {
        documentId: docId,
        documentType,
        filename: params.originalFilename,
        militarId: params.targetMilitarId,
        recordsCreated: 0,
        skippedDuplicates: 0,
        reviewStatus: 'pendente_conferencia',
        filedInPendentes: true,
        aiError: msg,
      };
    }
  }

  app.post(
    '/api/documents/import',
    requireAuth,
    requireRole(['administrador', 'operador']),
    upload.array('files', 20),
    async (req: AuthenticatedRequest, res) => {
      const files = (req.files as Express.Multer.File[]) || [];
      const targetMilitarId = String(req.body.militarId || '').trim() || null;
      const documentType = normalizeDocumentType(req.body.documentType);
      const autoCreateMilitar = req.body.autoCreateMilitar !== 'false';
      const autoFillMilitar = req.body.autoFillMilitar !== 'false';
      const overwriteExistingFields = req.body.overwriteExistingFields !== 'false';
      const forceLink = req.body.forceLink === 'true';

      if (files.length === 0) {
        res.status(400).json({ error: 'Nenhum arquivo enviado.' });
        return;
      }

      const allMilitares = (
        db.prepare('SELECT * FROM militares').all() as Array<Record<string, unknown>>
      ).map(mapMilitarRow);

      const results = [];
      for (const file of files) {
        const result = await processImportedFile({
          filePath: file.path,
          originalFilename: file.originalname,
          mimeType: file.mimetype,
          fileSize: file.size,
          targetMilitarId,
          documentType,
          autoCreateMilitar,
          autoFillMilitar,
          overwriteExistingFields,
          forceLink,
          user: req.user!,
          allMilitares,
        });
        results.push(result);
      }

      res.status(201).json({ results });
    }
  );

  app.post(
    '/api/documents/:id/reprocess',
    requireAuth,
    requireRole(['administrador', 'operador']),
    async (req: AuthenticatedRequest, res) => {
      const { id } = req.params;
      const existing = db.prepare('SELECT * FROM imported_documents WHERE id = ?').get(id) as
        | Record<string, unknown>
        | undefined;
      if (!existing) {
        res.status(404).json({ error: 'Documento não encontrado.' });
        return;
      }

      const storedName = String(existing.storedPath || '');
      const resolved = storedName ? path.resolve(UPLOADS_DIR, path.basename(storedName)) : '';
      if (!resolved || !resolved.startsWith(UPLOADS_DIR + path.sep) || !fs.existsSync(resolved)) {
        res.status(404).json({ error: 'Arquivo físico original não encontrado para reprocessamento.' });
        return;
      }

      const body = (req.body || {}) as {
        militarId?: string | null;
        documentType?: DocType;
        autoCreateMilitar?: boolean;
        autoFillMilitar?: boolean;
        overwriteExistingFields?: boolean;
        forceLink?: boolean;
      };

      const documentType = normalizeDocumentType(
        body.documentType !== undefined ? body.documentType : existing.documentType
      );

      let parsed: ParsedSheetResult;
      try {
        parsed = await analyzeAlterationDocument({
          filePath: resolved,
          mimeType: String(existing.mimeType || 'application/octet-stream'),
          originalFilename: String(existing.originalFilename || 'documento.pdf'),
          documentType,
        });
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Falha na leitura automática pela IA.';
        db.prepare('UPDATE imported_documents SET aiNotes = ?, updatedAt = ? WHERE id = ?').run(
          msg,
          new Date().toISOString(),
          id
        );
        res.status(502).json({ error: msg });
        return;
      }

      const allMilitares = (
        db.prepare('SELECT * FROM militares').all() as Array<Record<string, unknown>>
      ).map(mapMilitarRow);

      const requestedMilitarId =
        body.militarId !== undefined
          ? body.militarId
          : (existing.militarId as string | null);

      let matchedMilitar: Militar | undefined;
      if (requestedMilitarId) {
        matchedMilitar = allMilitares.find((m) => m.id === requestedMilitarId);
      }

      if (!matchedMilitar && parsed.detectedRgPm) {
        const detKey = rgPmMatchKey(parsed.detectedRgPm);
        if (detKey) {
          matchedMilitar = allMilitares.find((m) => rgPmMatchKey(m.rgPm) === detKey);
        }
      }

      const now = new Date().toISOString();
      let militarAutoCreated = false;
      if (!matchedMilitar && body.autoCreateMilitar !== false && parsed.detectedRgPm && parsed.detectedName) {
        const newId = randomUUID();
        db.prepare(`
          INSERT INTO militares (
            id, rgPm, fullName, rank, inclusionDate, inclusionBulletin,
            upm, behavior, functionalStatus, notes, folderId, archived, createdAt, updatedAt
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'Ativo', ?, NULL, 0, ?, ?)
        `).run(
          newId,
          parsed.detectedRgPm,
          parsed.detectedName,
          parsed.detectedRank || 'Sd PM',
          parsed.detectedInclusionDate,
          parsed.detectedBulletin,
          parsed.detectedUpm,
          parsed.detectedBehavior || 'Bom',
          documentType === 'extrato_base'
            ? 'Cadastro e base inicial criados automaticamente pela IA ao reprocessar Extrato Antigo.'
            : 'Cadastro criado automaticamente pela IA ao reprocessar Folha de Alterações.',
          now,
          now
        );
        matchedMilitar = mapMilitarRow(
          db.prepare('SELECT * FROM militares WHERE id = ?').get(newId) as Record<string, unknown>
        );
        militarAutoCreated = true;
      }

      const rgDiverges = Boolean(
        matchedMilitar &&
          parsed.detectedRgPm &&
          rgPmMatchKey(parsed.detectedRgPm) !== rgPmMatchKey(matchedMilitar.rgPm)
      );

      let updatedFields: string[] = [];
      if (
        matchedMilitar &&
        (!rgDiverges || body.forceLink === true) &&
        body.autoFillMilitar !== false &&
        !militarAutoCreated
      ) {
        const fillRes = autoFillMilitarFromParsed(matchedMilitar, parsed, {
          overwriteExisting: body.overwriteExistingFields !== false,
          documentType,
          user: req.user!,
        });
        matchedMilitar = fillRes.militar;
        updatedFields = fillRes.updatedFields;
      }

      const discrepancies = matchedMilitar ? computeDiscrepancies(matchedMilitar, parsed) : [];

      const hasIssues =
        !matchedMilitar ||
        (rgDiverges && body.forceLink !== true) ||
        parsed.hasDoubtOrIncompleteOcr ||
        discrepancies.length > 0 ||
        parsed.records.some((r) => r.needsReview);

      const isVerifiedBase = documentType === 'extrato_base' && !hasIssues;

      let recordsCreated = 0;
      let skippedDuplicates = 0;
      let recordsBreakdown = { elogios: 0, punicoes: 0, outras: 0 };
      let addedRecordsPreview: Array<Record<string, unknown>> = [];
      if (matchedMilitar && (!rgDiverges || body.forceLink === true)) {
        const inserted = insertParsedRecordsForDocument({
          militarId: matchedMilitar.id,
          documentId: id,
          parsed,
          replaceExistingForDoc: true,
          markVerified: isVerifiedBase,
        });
        recordsCreated = inserted.createdCount;
        skippedDuplicates = inserted.skippedDuplicates;
        recordsBreakdown = inserted.breakdown;
        addedRecordsPreview = inserted.addedRecordsPreview;
      }

      const nextReviewStatus = isVerifiedBase
        ? 'conferido'
        : String(existing.reviewStatus || 'pendente_conferencia');

      db.prepare(`
        UPDATE imported_documents SET
          militarId = ?,
          documentType = ?,
          extractedText = ?,
          detectedName = ?,
          detectedRgPm = ?,
          detectedRank = ?,
          detectedInclusionDate = ?,
          detectedBulletin = ?,
          detectedUpm = ?,
          detectedBehavior = ?,
          yearsWithNoAlterationsJson = ?,
          discrepanciesJson = ?,
          aiNotes = ?,
          reviewStatus = ?,
          reviewNotes = ?,
          updatedAt = ?
        WHERE id = ?
      `).run(
        matchedMilitar?.id ?? null,
        documentType,
        parsed.extractedFullText,
        parsed.detectedName,
        parsed.detectedRgPm,
        parsed.detectedRank,
        parsed.detectedInclusionDate,
        parsed.detectedBulletin,
        parsed.detectedUpm,
        parsed.detectedBehavior,
        JSON.stringify(parsed.yearsWithNoAlterations),
        JSON.stringify(discrepancies),
        parsed.aiNotes,
        nextReviewStatus,
        isVerifiedBase
          ? 'Extrato antigo validado como base permanente do militar.'
          : hasIssues
            ? 'Reprocessado pela IA. Encaminhado para conferência humana.'
            : 'Reprocessado pela IA e preenchido na ficha. Aguardando confirmação.',
        now,
        id
      );

      try {
        if (matchedMilitar) {
          syncMilitarLocalArchive(matchedMilitar.id);
        } else {
          syncAllLocalArchive();
        }
      } catch {
        // non-blocking
      }

      writeAuditLog({
        userId: req.user!.id,
        userName: req.user!.fullName,
        userRole: req.user!.role,
        militarId: matchedMilitar?.id ?? null,
        action: 'REPROCESS_DOCUMENT',
        entityType: 'document',
        entityId: id,
        details: `Reprocessou com IA "${String(existing.originalFilename)}" (+${recordsCreated} registro(s), ${skippedDuplicates} duplicado(s)${updatedFields.length ? `, campos preenchidos: ${updatedFields.join(', ')}` : ''}).`,
      });

      const recordsPreview = parsed.records.map((r) => ({
        category: r.category,
        year: r.year,
        month: r.month,
        publicationDate: r.publicationDate,
        bulletinNumber: r.bulletinNumber,
        recordType: r.recordType,
        sanction: r.sanction,
        procedureStatus: r.procedureStatus,
        elogioScope: r.elogioScope,
        fullText: r.fullText,
      }));

      res.json({
        ok: true,
        documentId: id,
        documentType,
        militarId: matchedMilitar?.id ?? null,
        militarName: matchedMilitar?.fullName ?? null,
        militarRank: matchedMilitar?.rank ?? null,
        militarRgPm: matchedMilitar?.rgPm ?? null,
        militarAutoCreated,
        updatedFields,
        recordsCreated,
        skippedDuplicates,
        recordsBreakdown,
        recordsPreview,
        addedRecordsPreview,
        yearsWithNoAlterations: parsed.yearsWithNoAlterations,
        discrepancies,
        rgDiverges,
        detected: {
          name: parsed.detectedName,
          rgPm: parsed.detectedRgPm,
          rank: parsed.detectedRank,
          inclusionDate: parsed.detectedInclusionDate,
          bulletin: parsed.detectedBulletin,
          upm: parsed.detectedUpm,
          behavior: parsed.detectedBehavior,
        },
        aiNotes: parsed.aiNotes,
      });
    }
  );

  app.get('/api/documents/:id/file', requireAuth, async (req, res) => {
    const docRow = db
      .prepare('SELECT originalFilename, mimeType, storedPath FROM imported_documents WHERE id = ?')
      .get(req.params.id) as
      | { originalFilename: string; mimeType: string; storedPath: string }
      | undefined;

    if (!docRow) {
      res.status(404).json({ error: 'Documento não encontrado.' });
      return;
    }

    const resolved = docRow.storedPath ? path.resolve(UPLOADS_DIR, path.basename(docRow.storedPath)) : '';
    if (resolved && resolved.startsWith(UPLOADS_DIR + path.sep) && fs.existsSync(resolved)) {
      res.setHeader('Content-Type', docRow.mimeType || 'application/octet-stream');
      res.setHeader(
        'Content-Disposition',
        `attachment; filename="${encodeURIComponent(docRow.originalFilename)}"`
      );
      fs.createReadStream(resolved).pipe(res);
      return;
    }

    res.status(404).json({
      error: 'Arquivo físico não encontrado no armazenamento local.',
    });
  });

  app.patch('/api/documents/:id', requireAuth, requireRole(['administrador', 'operador']), async (req: AuthenticatedRequest, res) => {
    const { id } = req.params;
    const existing = db.prepare('SELECT * FROM imported_documents WHERE id = ?').get(id) as
      | Record<string, unknown>
      | undefined;
    if (!existing) {
      res.status(404).json({ error: 'Documento não encontrado.' });
      return;
    }

    const { militarId, reviewStatus, reviewNotes, applyDetectedToMilitar } = req.body as {
      militarId?: string | null;
      reviewStatus?: 'pendente_conferencia' | 'conferido' | 'rejeitado';
      reviewNotes?: string;
      applyDetectedToMilitar?: boolean;
    };

    const nextMilitarId = militarId !== undefined ? militarId : (existing.militarId as string | null);
    const now = new Date().toISOString();

    let discrepancies: DiscrepancyItem[] = [];
    let refreshedMilitar: Militar | null = null;
    if (nextMilitarId) {
      const mRow = db.prepare('SELECT * FROM militares WHERE id = ?').get(nextMilitarId) as
        | Record<string, unknown>
        | undefined;
      if (!mRow) {
        res.status(404).json({ error: 'Militar vinculado não encontrado.' });
        return;
      }

      if (applyDetectedToMilitar) {
        db.prepare(`
          UPDATE militares SET
            fullName = COALESCE(NULLIF(?, ''), fullName),
            rank = COALESCE(NULLIF(?, ''), rank),
            inclusionDate = COALESCE(NULLIF(?, ''), inclusionDate),
            inclusionBulletin = COALESCE(NULLIF(?, ''), inclusionBulletin),
            upm = COALESCE(NULLIF(?, ''), upm),
            behavior = COALESCE(NULLIF(?, ''), behavior),
            updatedAt = ?
          WHERE id = ?
        `).run(
          String(existing.detectedName || ''),
          String(existing.detectedRank || ''),
          String(existing.detectedInclusionDate || ''),
          String(existing.detectedBulletin || ''),
          String(existing.detectedUpm || ''),
          String(existing.detectedBehavior || ''),
          now,
          nextMilitarId
        );
      }

      refreshedMilitar = mapMilitarRow(
        db.prepare('SELECT * FROM militares WHERE id = ?').get(nextMilitarId) as Record<string, unknown>
      );
      discrepancies = computeDiscrepancies(refreshedMilitar, {
        detectedName: String(existing.detectedName || ''),
        detectedRgPm: String(existing.detectedRgPm || ''),
        detectedRank: String(existing.detectedRank || ''),
        detectedInclusionDate: String(existing.detectedInclusionDate || ''),
        detectedBulletin: String(existing.detectedBulletin || ''),
        detectedUpm: String(existing.detectedUpm || ''),
        detectedBehavior: String(existing.detectedBehavior || ''),
      });
    }

    db.prepare(`
      UPDATE imported_documents SET
        militarId = ?, reviewStatus = ?, reviewNotes = ?, discrepanciesJson = ?, updatedAt = ?
      WHERE id = ?
    `).run(
      nextMilitarId,
      reviewStatus || String(existing.reviewStatus),
      reviewNotes !== undefined ? reviewNotes : String(existing.reviewNotes || ''),
      JSON.stringify(discrepancies),
      now,
      id
    );

    if (reviewStatus === 'conferido' && nextMilitarId) {
      db.prepare(`
        UPDATE alteration_records SET verified = 1, needsReview = 0, updatedAt = ?
        WHERE documentId = ?
      `).run(now, id);
    }

    try {
      if (nextMilitarId) {
        syncMilitarLocalArchive(nextMilitarId);
      } else {
        syncAllLocalArchive();
      }
    } catch {
      // non-blocking
    }

    writeAuditLog({
      userId: req.user!.id,
      userName: req.user!.fullName,
      userRole: req.user!.role,
      militarId: nextMilitarId,
      action: 'REVIEW_DOCUMENT',
      entityType: 'document',
      entityId: id,
      details: `Conferência do documento "${String(existing.originalFilename)}" atualizada para ${reviewStatus || String(existing.reviewStatus)}.`,
    });

    res.json({ ok: true, discrepancies });
  });

  // --- ALTERATION RECORDS ---
  app.post('/api/records', requireAuth, requireRole(['administrador', 'operador']), async (req: AuthenticatedRequest, res) => {
    const body = req.body as Record<string, unknown>;
    const militarId = String(body.militarId || '').trim();
    const category = String(body.category || '').trim();
    const fullText = String(body.fullText || '').trim();

    if (!militarId || !VALID_CATEGORIES.has(category) || !fullText) {
      res.status(400).json({ error: 'Militar, categoria válida e texto integral são obrigatórios.' });
      return;
    }

    const mil = db.prepare('SELECT id FROM militares WHERE id = ?').get(militarId);
    if (!mil) {
      res.status(404).json({ error: 'Militar não encontrado.' });
      return;
    }

    const id = randomUUID();
    const now = new Date().toISOString();
    const year = Number(body.year) || new Date().getFullYear();
    const month = Math.min(12, Math.max(1, Number(body.month) || 1));

    db.prepare(`
      INSERT INTO alteration_records (
        id, militarId, documentId, category, year, month,
        publicationDate, bulletinNumber, recordType, nature, sanction,
        procedureStatus, elogioScope, fullText, publicationSource,
        needsReview, reviewReason, verified, createdAt, updatedAt
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, '', 1, ?, ?)
    `).run(
      id,
      militarId,
      body.documentId ? String(body.documentId) : null,
      category,
      year,
      month,
      String(body.publicationDate || '').trim(),
      String(body.bulletinNumber || '').trim(),
      String(body.recordType || '').trim(),
      String(body.nature || '').trim(),
      String(body.sanction || '').trim(),
      String(body.procedureStatus || 'outro'),
      String(body.elogioScope || 'na'),
      fullText,
      String(body.publicationSource || '').trim(),
      now,
      now
    );

    writeAuditLog({
      userId: req.user!.id,
      userName: req.user!.fullName,
      userRole: req.user!.role,
      militarId,
      action: 'CREATE_RECORD',
      entityType: 'record',
      entityId: id,
      details: `Registrou manualmente alteração na categoria ${category} (${year}/${month}).`,
    });

    try {
      syncMilitarLocalArchive(militarId);
    } catch {
      // non-blocking
    }

    const created = db.prepare('SELECT * FROM alteration_records WHERE id = ?').get(id) as Record<string, unknown>;
    res.status(201).json({ record: mapRecordRow(created) });
  });

  app.patch('/api/records/:id', requireAuth, requireRole(['administrador', 'operador']), async (req: AuthenticatedRequest, res) => {
    const { id } = req.params;
    const existing = db.prepare('SELECT * FROM alteration_records WHERE id = ?').get(id) as
      | Record<string, unknown>
      | undefined;
    if (!existing) {
      res.status(404).json({ error: 'Registro não encontrado.' });
      return;
    }

    const body = req.body as Record<string, unknown>;
    const nextCategory = body.category ? String(body.category) : String(existing.category);
    if (!VALID_CATEGORIES.has(nextCategory)) {
      res.status(400).json({ error: 'Categoria inválida.' });
      return;
    }

    const now = new Date().toISOString();
    db.prepare(`
      UPDATE alteration_records SET
        category = ?, year = ?, month = ?, publicationDate = ?, bulletinNumber = ?,
        recordType = ?, nature = ?, sanction = ?, procedureStatus = ?, elogioScope = ?,
        fullText = ?, publicationSource = ?, needsReview = ?, reviewReason = ?, verified = ?, updatedAt = ?
      WHERE id = ?
    `).run(
      nextCategory,
      body.year !== undefined ? Number(body.year) : Number(existing.year),
      body.month !== undefined ? Math.min(12, Math.max(1, Number(body.month))) : Number(existing.month),
      body.publicationDate !== undefined ? String(body.publicationDate).trim() : String(existing.publicationDate),
      body.bulletinNumber !== undefined ? String(body.bulletinNumber).trim() : String(existing.bulletinNumber),
      body.recordType !== undefined ? String(body.recordType).trim() : String(existing.recordType),
      body.nature !== undefined ? String(body.nature).trim() : String(existing.nature),
      body.sanction !== undefined ? String(body.sanction).trim() : String(existing.sanction),
      body.procedureStatus !== undefined ? String(body.procedureStatus) : String(existing.procedureStatus),
      body.elogioScope !== undefined ? String(body.elogioScope) : String(existing.elogioScope),
      body.fullText !== undefined ? String(body.fullText).trim() : String(existing.fullText),
      body.publicationSource !== undefined ? String(body.publicationSource).trim() : String(existing.publicationSource),
      typeof body.needsReview === 'boolean' ? (body.needsReview ? 1 : 0) : Number(existing.needsReview),
      body.reviewReason !== undefined ? String(body.reviewReason).trim() : String(existing.reviewReason),
      typeof body.verified === 'boolean' ? (body.verified ? 1 : 0) : Number(existing.verified),
      now,
      id
    );

    writeAuditLog({
      userId: req.user!.id,
      userName: req.user!.fullName,
      userRole: req.user!.role,
      militarId: String(existing.militarId),
      action: 'UPDATE_RECORD',
      entityType: 'record',
      entityId: id,
      details: `Editou/validou registro (${nextCategory}) manualmente durante conferência.`,
    });

    try {
      syncMilitarLocalArchive(String(existing.militarId));
    } catch {
      // non-blocking
    }

    const updated = db.prepare('SELECT * FROM alteration_records WHERE id = ?').get(id) as Record<string, unknown>;
    res.json({ record: mapRecordRow(updated) });
  });

  app.delete('/api/records/:id', requireAuth, requireRole(['administrador', 'operador']), async (req: AuthenticatedRequest, res) => {
    const { id } = req.params;
    const existing = db.prepare('SELECT * FROM alteration_records WHERE id = ?').get(id) as
      | Record<string, unknown>
      | undefined;
    if (!existing) {
      res.status(404).json({ error: 'Registro não encontrado.' });
      return;
    }

    db.prepare('DELETE FROM alteration_records WHERE id = ?').run(id);
    writeAuditLog({
      userId: req.user!.id,
      userName: req.user!.fullName,
      userRole: req.user!.role,
      militarId: String(existing.militarId),
      action: 'DELETE_RECORD',
      entityType: 'record',
      entityId: id,
      details: `Removeu registro da categoria ${String(existing.category)}.`,
    });

    try {
      syncMilitarLocalArchive(String(existing.militarId));
    } catch {
      // non-blocking
    }

    res.json({ ok: true });
  });

  // --- EXTRACTS GENERATION & EXPORT ---
  app.get('/api/extracts', requireAuth, (req, res) => {
    const militarId = String(req.query.militarId || '').trim();
    const rows = db
      .prepare(`
        SELECT e.*, m.fullName as militarName, m.rgPm as militarRgPm, m.rank as militarRank
        FROM generated_extracts e
        JOIN militares m ON m.id = e.militarId
        ORDER BY e.createdAt DESC
      `)
      .all() as Array<Record<string, unknown>>;

    res.json({
      extracts: militarId ? rows.filter((r) => r.militarId === militarId) : rows,
    });
  });

  async function createExtractForMilitar(params: {
    militarId: string;
    locationDate?: string;
    commanderName?: string;
    commanderRank?: string;
    commanderRgPm?: string;
    commanderTitle?: string;
    drafterName?: string;
    drafterRank?: string;
    drafterRgPm?: string;
    drafterTitle?: string;
    closingTemplate?: string;
    user: NonNullable<AuthenticatedRequest['user']>;
  }) {
    const mRow = db.prepare('SELECT * FROM militares WHERE id = ?').get(params.militarId) as
      | Record<string, unknown>
      | undefined;
    if (!mRow) {
      throw new Error(`Militar não encontrado (${params.militarId}).`);
    }
    const militar = mapMilitarRow(mRow);
    const records = (
      db
        .prepare('SELECT * FROM alteration_records WHERE militarId = ? ORDER BY year ASC, month ASC, publicationDate ASC')
        .all(params.militarId) as Array<Record<string, unknown>>
    ).map(mapRecordRow);

    const settings = getSystemSettings();
    const commanderName = params.commanderName?.trim() || settings.commanderName;
    const commanderRank = params.commanderRank?.trim() || settings.commanderRank;
    const commanderRgPm = params.commanderRgPm?.trim() || settings.commanderRgPm;
    const commanderTitle = params.commanderTitle?.trim() || settings.commanderTitle;

    const drafterName = params.drafterName?.trim() || params.user.fullName;
    const drafterRank = params.drafterRank?.trim() || params.user.rank;
    const drafterRgPm =
      params.drafterRgPm !== undefined ? params.drafterRgPm.trim() : params.user.rgPm || '';
    const drafterTitle =
      params.drafterTitle !== undefined
        ? params.drafterTitle.trim()
        : params.user.functionalTitle || '';

    const locationDate = params.locationDate?.trim() || formatTodayPtBr();
    const template = params.closingTemplate?.trim() || settings.closingTemplate;
    const closingText = buildClosingText(template, {
      commanderRank,
      commanderName,
      commanderRgPm,
      commanderTitle,
      drafterRank,
      drafterName,
      drafterRgPm,
      drafterTitle,
    });

    const prevVer = (
      db
        .prepare('SELECT COALESCE(MAX(version), 0) as maxVer FROM generated_extracts WHERE militarId = ?')
        .get(militar.id) as { maxVer: number }
    ).maxVer;
    const version = prevVer + 1;

    const extractId = randomUUID();
    const generated = await generateExtractFiles({
      extractId,
      militar,
      records,
      settings,
      locationDate,
      commanderName,
      commanderRank,
      commanderRgPm,
      commanderTitle,
      drafterName,
      drafterRank,
      drafterRgPm,
      drafterTitle,
      closingText,
      outputDir: EXPORTS_DIR,
    });

    const now = new Date().toISOString();
    const title = `Extrato de Alterações – ${militar.rank} ${militar.fullName} (v${version})`;

    db.prepare(`
      INSERT INTO generated_extracts (
        id, militarId, mode, version, title, locationDate,
        commanderName, commanderRank, commanderRgPm, commanderTitle,
        drafterName, drafterRank, drafterRgPm, drafterTitle,
        closingText, pdfPath, docxPath, snapshotJson, generatedBy, createdAt
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      extractId,
      militar.id,
      generated.mode,
      version,
      title,
      locationDate,
      commanderName,
      commanderRank,
      commanderRgPm,
      commanderTitle,
      drafterName,
      drafterRank,
      drafterRgPm,
      drafterTitle,
      closingText,
      path.basename(generated.pdfPath),
      path.basename(generated.docxPath),
      JSON.stringify({ militar, recordsCount: records.length }),
      params.user.fullName,
      now
    );

    try {
      syncMilitarLocalArchive(militar.id);
    } catch {
      // non-blocking
    }

    writeAuditLog({
      userId: params.user.id,
      userName: params.user.fullName,
      userRole: params.user.role,
      militarId: militar.id,
      action: 'GENERATE_EXTRACT',
      entityType: 'extract',
      entityId: extractId,
      details: `Gerou Extrato v${version} (${generated.mode === 'sem_alteracoes' ? 'Sem Alterações' : 'Com Alterações'}) em PDF e DOCX · Confeccionado por ${drafterRank} ${drafterName}.`,
    });

    return {
      id: extractId,
      militarId: militar.id,
      militarName: militar.fullName,
      militarRgPm: militar.rgPm,
      militarRank: militar.rank,
      mode: generated.mode,
      version,
      title,
      locationDate,
      commanderName,
      commanderRank,
      commanderRgPm,
      commanderTitle,
      drafterName,
      drafterRank,
      drafterRgPm,
      drafterTitle,
      closingText,
      pdfPath: path.basename(generated.pdfPath),
      docxPath: path.basename(generated.docxPath),
      generatedBy: params.user.fullName,
      createdAt: now,
    };
  }

  app.post('/api/extracts/generate', requireAuth, requireRole(['administrador', 'operador']), async (req: AuthenticatedRequest, res) => {
    const body = req.body as Record<string, unknown>;
    if (body.confirmed !== true) {
      res.status(400).json({
        error: 'É obrigatória a confirmação da conferência antes da geração definitiva do extrato.',
      });
      return;
    }
    const militarId = String(body.militarId || '').trim();
    if (!militarId) {
      res.status(400).json({ error: 'Informe o militar.' });
      return;
    }

    try {
      const extract = await createExtractForMilitar({
        militarId,
        locationDate: body.locationDate ? String(body.locationDate) : undefined,
        commanderName: body.commanderName ? String(body.commanderName) : undefined,
        commanderRank: body.commanderRank ? String(body.commanderRank) : undefined,
        commanderRgPm: body.commanderRgPm ? String(body.commanderRgPm) : undefined,
        commanderTitle: body.commanderTitle ? String(body.commanderTitle) : undefined,
        drafterName: body.drafterName !== undefined ? String(body.drafterName) : undefined,
        drafterRank: body.drafterRank !== undefined ? String(body.drafterRank) : undefined,
        drafterRgPm: body.drafterRgPm !== undefined ? String(body.drafterRgPm) : undefined,
        drafterTitle: body.drafterTitle !== undefined ? String(body.drafterTitle) : undefined,
        closingTemplate: body.closingTemplate ? String(body.closingTemplate) : undefined,
        user: req.user!,
      });
      res.status(201).json({ extract });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Erro ao gerar extrato.' });
    }
  });

  app.post('/api/extracts/batch', requireAuth, requireRole(['administrador', 'operador']), async (req: AuthenticatedRequest, res) => {
    const body = req.body as {
      militarIds?: string[];
      confirmed?: boolean;
      requireImportedSheet?: boolean;
      locationDate?: string;
      commanderName?: string;
      commanderRank?: string;
      commanderRgPm?: string;
      commanderTitle?: string;
      drafterName?: string;
      drafterRank?: string;
      drafterRgPm?: string;
      drafterTitle?: string;
    };

    if (body.confirmed !== true) {
      res.status(400).json({ error: 'Confirme a conferência do lote antes de gerar os extratos.' });
      return;
    }
    const ids = Array.isArray(body.militarIds) ? body.militarIds.filter(Boolean) : [];
    if (ids.length === 0) {
      res.status(400).json({ error: 'Selecione ao menos um militar para geração em lote.' });
      return;
    }

    const generated: Array<Record<string, unknown>> = [];
    const skipped: Array<{ militarId: string; reason: string }> = [];

    for (const mId of ids) {
      const docCount = (
        db.prepare('SELECT COUNT(*) as total FROM imported_documents WHERE militarId = ?').get(mId) as {
          total: number;
        }
      ).total;

      if (body.requireImportedSheet && docCount === 0) {
        skipped.push({
          militarId: mId,
          reason: 'Militar não possui Folha de Alterações importada.',
        });
        continue;
      }

      try {
        const ext = await createExtractForMilitar({
          militarId: mId,
          locationDate: body.locationDate,
          commanderName: body.commanderName,
          commanderRank: body.commanderRank,
          commanderRgPm: body.commanderRgPm,
          commanderTitle: body.commanderTitle,
          drafterName: body.drafterName,
          drafterRank: body.drafterRank,
          drafterRgPm: body.drafterRgPm,
          drafterTitle: body.drafterTitle,
          user: req.user!,
        });
        generated.push(ext);
      } catch (err) {
        skipped.push({
          militarId: mId,
          reason: err instanceof Error ? err.message : 'Falha na geração.',
        });
      }
    }

    res.status(201).json({ generated, skipped });
  });

  app.post('/api/extracts/batch-zip', requireAuth, async (req, res) => {
    const { extractIds, format } = req.body as {
      extractIds?: string[];
      format?: 'pdf' | 'docx' | 'both';
    };
    const ids = Array.isArray(extractIds) ? extractIds.filter(Boolean) : [];
    if (ids.length === 0) {
      res.status(400).json({ error: 'Selecione os extratos para exportar.' });
      return;
    }

    const zip = new JSZip();
    const targetFormat = format || 'both';

    for (const id of ids) {
      const row = db
        .prepare(`
          SELECT e.*, m.fullName, m.rgPm, m.rank
          FROM generated_extracts e
          JOIN militares m ON m.id = e.militarId
          WHERE e.id = ?
        `)
        .get(id) as
        | {
            pdfPath: string;
            docxPath: string;
            version?: number;
            fullName: string;
            rgPm: string;
            rank: string;
          }
        | undefined;
      if (!row) continue;

      const verTag = row.version ? `_v${row.version}` : '';
      const safeBase = `${row.rgPm.replace(/[^a-zA-Z0-9_-]/g, '_')} - ${row.rank} ${row.fullName}${verTag}`.replace(/[/\\:*?"<>|]/g, '');

      if (targetFormat === 'pdf' || targetFormat === 'both') {
        const p = row.pdfPath ? path.resolve(EXPORTS_DIR, path.basename(row.pdfPath)) : '';
        if (p && p.startsWith(EXPORTS_DIR + path.sep) && fs.existsSync(p)) {
          zip.file(`${safeBase}.pdf`, fs.readFileSync(p));
        }
      }
      if (targetFormat === 'docx' || targetFormat === 'both') {
        const p = row.docxPath ? path.resolve(EXPORTS_DIR, path.basename(row.docxPath)) : '';
        if (p && p.startsWith(EXPORTS_DIR + path.sep) && fs.existsSync(p)) {
          zip.file(`${safeBase}.docx`, fs.readFileSync(p));
        }
      }
    }

    const zipBuffer = await zip.generateAsync({ type: 'nodebuffer' });
    res.setHeader('Content-Type', 'application/zip');
    res.setHeader('Content-Disposition', 'attachment; filename="extratos_pmmt_lote.zip"');
    res.send(zipBuffer);
  });

  app.get('/api/extracts/:id/download/:format', requireAuth, async (req, res) => {
    const { id, format } = req.params;
    if (format !== 'pdf' && format !== 'docx') {
      res.status(400).json({ error: 'Formato inválido. Utilize pdf ou docx.' });
      return;
    }

    const row = db
      .prepare(`
        SELECT e.pdfPath, e.docxPath, e.version, m.rgPm, m.fullName
        FROM generated_extracts e
        JOIN militares m ON m.id = e.militarId
        WHERE e.id = ?
      `)
      .get(id) as
      | {
          pdfPath: string;
          docxPath: string;
          version: number;
          rgPm: string;
          fullName: string;
        }
      | undefined;

    if (!row) {
      res.status(404).json({ error: 'Extrato não encontrado.' });
      return;
    }

    const filename = format === 'pdf' ? row.pdfPath : row.docxPath;
    const downloadName = `Extrato_${row.rgPm}_${row.fullName.replace(/\s+/g, '_')}_v${row.version || 1}.${format}`;
    const mimeType =
      format === 'pdf'
        ? 'application/pdf'
        : 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';

    const resolved = filename ? path.resolve(EXPORTS_DIR, path.basename(filename)) : '';
    if (resolved && resolved.startsWith(EXPORTS_DIR + path.sep) && fs.existsSync(resolved)) {
      res.setHeader('Content-Type', mimeType);
      res.setHeader('Content-Disposition', `attachment; filename="${encodeURIComponent(downloadName)}"`);
      fs.createReadStream(resolved).pipe(res);
      return;
    }

    res.status(404).json({
      error: 'Arquivo do extrato não encontrado no armazenamento local.',
    });
  });

  // --- SETTINGS, AUDIT LOGS & BACKUP ---
  app.get('/api/settings', requireAuth, (_req, res) => {
    res.json({ settings: getSystemSettings() });
  });

  app.patch('/api/settings', requireAuth, requireRole(['administrador']), (req: AuthenticatedRequest, res) => {
    const current = getSystemSettings();
    const b = req.body as Partial<SystemSettings>;
    const now = new Date().toISOString();

    db.prepare(`
      UPDATE system_settings SET
        institutionHeaderLine1 = ?, institutionHeaderLine2 = ?,
        institutionHeaderLine3 = ?, institutionHeaderLine4 = ?,
        unitLocation = ?, commanderName = ?, commanderRank = ?,
        commanderRgPm = ?, commanderTitle = ?, closingTemplate = ?, updatedAt = ?
      WHERE id = 'default'
    `).run(
      b.institutionHeaderLine1?.trim() || current.institutionHeaderLine1,
      b.institutionHeaderLine2?.trim() || current.institutionHeaderLine2,
      b.institutionHeaderLine3?.trim() || current.institutionHeaderLine3,
      b.institutionHeaderLine4?.trim() || current.institutionHeaderLine4,
      b.unitLocation?.trim() || current.unitLocation,
      b.commanderName?.trim() || current.commanderName,
      b.commanderRank?.trim() || current.commanderRank,
      b.commanderRgPm?.trim() || current.commanderRgPm,
      b.commanderTitle?.trim() || current.commanderTitle,
      b.closingTemplate?.trim() || current.closingTemplate,
      now
    );

    writeAuditLog({
      userId: req.user!.id,
      userName: req.user!.fullName,
      userRole: req.user!.role,
      action: 'UPDATE_SETTINGS',
      entityType: 'settings',
      entityId: 'default',
      details: 'Atualizou parâmetros institucionais e dados do comandante.',
    });

    res.json({ settings: getSystemSettings() });
  });

  app.get('/api/audit-logs', requireAuth, (req, res) => {
    const militarId = String(req.query.militarId || '').trim();
    const rows = militarId
      ? db.prepare('SELECT * FROM audit_logs WHERE militarId = ? ORDER BY createdAt DESC LIMIT 150').all(militarId)
      : db.prepare('SELECT * FROM audit_logs ORDER BY createdAt DESC LIMIT 150').all();
    res.json({ logs: rows });
  });

  app.get('/api/backup/export', requireAuth, requireRole(['administrador']), (req: AuthenticatedRequest, res) => {
    const payload = {
      exportedAt: new Date().toISOString(),
      version: 1,
      folders: db.prepare('SELECT * FROM folders').all(),
      militares: db.prepare('SELECT * FROM militares').all(),
      imported_documents: db.prepare('SELECT * FROM imported_documents').all(),
      alteration_records: db.prepare('SELECT * FROM alteration_records').all(),
      generated_extracts: db.prepare('SELECT * FROM generated_extracts').all(),
      system_settings: db.prepare('SELECT * FROM system_settings').all(),
      audit_logs: db.prepare('SELECT * FROM audit_logs').all(),
    };

    writeAuditLog({
      userId: req.user!.id,
      userName: req.user!.fullName,
      userRole: req.user!.role,
      action: 'EXPORT_BACKUP',
      entityType: 'backup',
      entityId: 'full',
      details: 'Realizou backup completo do banco de dados.',
    });

    res.setHeader('Content-Type', 'application/json');
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="backup_pmmt_${new Date().toISOString().slice(0, 10)}.json"`
    );
    res.send(JSON.stringify(payload, null, 2));
  });

  app.post('/api/backup/restore', requireAuth, requireRole(['administrador']), (req: AuthenticatedRequest, res) => {
    const data = req.body as Record<string, unknown[]>;
    if (!data || !Array.isArray(data.militares) || !Array.isArray(data.folders)) {
      res.status(400).json({ error: 'Arquivo de backup inválido.' });
      return;
    }

    try {
      db.exec('BEGIN TRANSACTION;');
      db.exec('DELETE FROM alteration_records;');
      db.exec('DELETE FROM generated_extracts;');
      db.exec('DELETE FROM imported_documents;');
      db.exec('DELETE FROM militares;');
      db.exec('DELETE FROM folders;');

      const insFolder = db.prepare(
        'INSERT INTO folders (id, name, parentId, archived, sortOrder, createdAt) VALUES (?, ?, ?, ?, ?, ?)'
      );
      for (const f of data.folders as Array<Record<string, unknown>>) {
        insFolder.run(
          String(f.id),
          String(f.name),
          f.parentId ? String(f.parentId) : null,
          Number(f.archived || 0),
          Number(f.sortOrder || 0),
          String(f.createdAt || new Date().toISOString())
        );
      }

      const insMil = db.prepare(`
        INSERT INTO militares (
          id, rgPm, fullName, rank, inclusionDate, inclusionBulletin,
          upm, behavior, functionalStatus, notes, folderId, archived, createdAt, updatedAt
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `);
      for (const m of data.militares as Array<Record<string, unknown>>) {
        insMil.run(
          String(m.id),
          String(m.rgPm),
          String(m.fullName),
          String(m.rank),
          String(m.inclusionDate || ''),
          String(m.inclusionBulletin || ''),
          String(m.upm || ''),
          String(m.behavior || 'Bom'),
          String(m.functionalStatus || 'Ativo'),
          String(m.notes || ''),
          m.folderId ? String(m.folderId) : null,
          Number(m.archived || 0),
          String(m.createdAt || new Date().toISOString()),
          String(m.updatedAt || new Date().toISOString())
        );
      }

      if (Array.isArray(data.imported_documents)) {
        const insDoc = db.prepare(`
          INSERT INTO imported_documents (
            id, militarId, originalFilename, mimeType, fileSize, storedPath, documentType,
            extractedText, detectedName, detectedRgPm, detectedRank,
            detectedInclusionDate, detectedBulletin, detectedUpm, detectedBehavior,
            yearsWithNoAlterationsJson, discrepanciesJson, aiNotes,
            reviewStatus, reviewNotes, uploadedBy, createdAt, updatedAt
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `);
        for (const d of data.imported_documents as Array<Record<string, unknown>>) {
          insDoc.run(
            String(d.id),
            d.militarId ? String(d.militarId) : null,
            String(d.originalFilename || ''),
            String(d.mimeType || 'application/octet-stream'),
            Number(d.fileSize || 0),
            String(d.storedPath || ''),
            normalizeDocumentType(d.documentType),
            String(d.extractedText || ''),
            String(d.detectedName || ''),
            String(d.detectedRgPm || ''),
            String(d.detectedRank || ''),
            String(d.detectedInclusionDate || ''),
            String(d.detectedBulletin || ''),
            String(d.detectedUpm || ''),
            String(d.detectedBehavior || ''),
            String(d.yearsWithNoAlterationsJson || '[]'),
            String(d.discrepanciesJson || '[]'),
            String(d.aiNotes || ''),
            String(d.reviewStatus || 'pendente_conferencia'),
            String(d.reviewNotes || ''),
            String(d.uploadedBy || ''),
            String(d.createdAt || new Date().toISOString()),
            String(d.updatedAt || new Date().toISOString())
          );
        }
      }

      if (Array.isArray(data.alteration_records)) {
        const insRec = db.prepare(`
          INSERT INTO alteration_records (
            id, militarId, documentId, category, year, month,
            publicationDate, bulletinNumber, recordType, nature, sanction,
            procedureStatus, elogioScope, fullText, publicationSource,
            needsReview, reviewReason, verified, createdAt, updatedAt
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `);
        for (const r of data.alteration_records as Array<Record<string, unknown>>) {
          insRec.run(
            String(r.id),
            String(r.militarId),
            r.documentId ? String(r.documentId) : null,
            String(r.category),
            Number(r.year || new Date().getFullYear()),
            Number(r.month || 1),
            String(r.publicationDate || ''),
            String(r.bulletinNumber || ''),
            String(r.recordType || ''),
            String(r.nature || ''),
            String(r.sanction || ''),
            String(r.procedureStatus || 'outro'),
            String(r.elogioScope || 'na'),
            String(r.fullText || ''),
            String(r.publicationSource || ''),
            Number(r.needsReview || 0),
            String(r.reviewReason || ''),
            Number(r.verified || 0),
            String(r.createdAt || new Date().toISOString()),
            String(r.updatedAt || new Date().toISOString())
          );
        }
      }

      db.exec('COMMIT;');
      try {
        syncAllLocalArchive();
      } catch {
        // non-blocking local mirror
      }
      writeAuditLog({
        userId: req.user!.id,
        userName: req.user!.fullName,
        userRole: req.user!.role,
        action: 'RESTORE_BACKUP',
        entityType: 'backup',
        entityId: 'full',
        details: 'Restaurou backup completo do sistema.',
      });
      res.json({ ok: true });
    } catch (err) {
      db.exec('ROLLBACK;');
      res.status(400).json({ error: err instanceof Error ? err.message : 'Falha na restauração do backup.' });
    }
  });

  // --- LOCAL PC STORAGE & ARCHIVE ROUTES ---
  app.get('/api/pc-storage/summary', requireAuth, (_req, res) => {
    try {
      const summary = getLocalArchiveSummary();
      res.json({ summary });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Erro ao consultar armazenamento local.' });
    }
  });

  app.post('/api/pc-storage/sync', requireAuth, requireRole(['administrador', 'operador']), (req: AuthenticatedRequest, res) => {
    try {
      const result = syncAllLocalArchive();
      const summary = getLocalArchiveSummary();
      writeAuditLog({
        userId: req.user!.id,
        userName: req.user!.fullName,
        userRole: req.user!.role,
        action: 'PC_STORAGE_SYNC',
        entityType: 'storage',
        entityId: 'local',
        details: `Reorganizou estrutura local de pastas no PC (${result.militaresCount} militares, ${result.pendingDocsCount} pendentes).`,
      });
      res.json({ ok: true, summary });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Erro ao sincronizar pastas locais.' });
    }
  });

  app.post(
    '/api/pc-storage/archive-path',
    requireAuth,
    requireRole(['administrador']),
    (req: AuthenticatedRequest, res) => {
      const b = req.body as { customPath?: string };
      const customPath = String(b.customPath || '').trim();

      try {
        if (customPath) {
          if (!path.isAbsolute(customPath)) {
            res.status(400).json({
              error:
                'Informe o caminho completo da pasta no computador (ex: C:\\PMMT\\Arquivos ou /home/usuario/PMMT).',
            });
            return;
          }

          const normalized = path.resolve(customPath);
          const forbiddenPrefixes = [
            '/',
            '/bin',
            '/boot',
            '/dev',
            '/etc',
            '/lib',
            '/proc',
            '/root',
            '/sbin',
            '/sys',
            '/usr',
            '/var',
          ];
          const upper = normalized.toUpperCase();
          if (
            forbiddenPrefixes.includes(normalized) ||
            upper.startsWith('C:\\WINDOWS') ||
            upper.startsWith('C:\\PROGRAM FILES')
          ) {
            res.status(400).json({
              error: 'Não é permitido utilizar pastas protegidas do sistema operacional.',
            });
            return;
          }

          const targetRoot = resolveTargetArchiveRoot(normalized);
          fs.mkdirSync(targetRoot, { recursive: true });
          fs.accessSync(targetRoot, fs.constants.W_OK);
        }

        const now = new Date().toISOString();
        db.prepare('UPDATE system_settings SET pcArchiveCustomPath = ?, updatedAt = ? WHERE id = ?').run(
          customPath,
          now,
          'default'
        );

        const result = syncAllLocalArchive();
        const summary = getLocalArchiveSummary();

        writeAuditLog({
          userId: req.user!.id,
          userName: req.user!.fullName,
          userRole: req.user!.role,
          action: 'UPDATE_PC_ARCHIVE_PATH',
          entityType: 'storage',
          entityId: 'local',
          details: customPath
            ? `Definiu pasta de armazenamento local no PC: ${summary.archiveRoot} (${result.militaresCount} militares sincronizados).`
            : `Restaurou pasta padrão de armazenamento local (${summary.archiveRoot}).`,
        });

        res.json({ ok: true, summary });
      } catch (err) {
        res.status(400).json({
          error:
            err instanceof Error
              ? `Não foi possível acessar ou gravar na pasta informada: ${err.message}`
              : 'Erro ao configurar pasta de armazenamento local.',
        });
      }
    }
  );

  app.get('/api/pc-storage/manifest', requireAuth, (_req, res) => {
    try {
      const files = listAllLocalArchiveFiles();
      res.json({ rootFolderName: 'GESTÃO ADMINISTRATIVA – PMMT', files });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Erro ao gerar lista de arquivos locais.' });
    }
  });

  app.get('/api/pc-storage/file', requireAuth, (req, res) => {
    const relPath = String(req.query.path || '').trim();
    if (!relPath) {
      res.status(400).json({ error: 'Caminho do arquivo não informado.' });
      return;
    }
    const archiveRoot = getPcArchiveRoot();
    const resolved = path.resolve(archiveRoot, relPath);
    if (!resolved.startsWith(archiveRoot + path.sep) || !fs.existsSync(resolved)) {
      res.status(404).json({ error: 'Arquivo não encontrado.' });
      return;
    }
    res.sendFile(resolved);
  });

  app.get('/api/pc-storage/export-zip', requireAuth, async (req: AuthenticatedRequest, res) => {
    try {
      const buf = await buildFullPcArchiveZip();
      writeAuditLog({
        userId: req.user!.id,
        userName: req.user!.fullName,
        userRole: req.user!.role,
        action: 'PC_EXPORT_FULL_ZIP',
        entityType: 'storage',
        entityId: 'local',
        details: 'Exportou estrutura completa de pastas e documentos para o computador (ZIP).',
      });
      res.setHeader('Content-Type', 'application/zip');
      res.setHeader(
        'Content-Disposition',
        `attachment; filename="GESTAO_ADMINISTRATIVA_PMMT_${new Date().toISOString().slice(0, 10)}.zip"`
      );
      res.send(buf);
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Erro ao gerar pacote ZIP para o PC.' });
    }
  });

  app.get('/api/pc-storage/militar/:id/zip', requireAuth, async (req, res) => {
    try {
      const pkg = await buildMilitarDossierZip(req.params.id);
      if (!pkg) {
        res.status(404).json({ error: 'Militar não encontrado.' });
        return;
      }
      res.setHeader('Content-Type', 'application/zip');
      res.setHeader(
        'Content-Disposition',
        `attachment; filename="${encodeURIComponent(pkg.filename)}"`
      );
      res.send(pkg.buffer);
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Erro ao gerar dossiê do militar.' });
    }
  });

  app.get('/api/pc-storage/militar-by-rg/:rgPm', requireAuth, (req, res) => {
    const rgMatch = rgPmMatchKey(req.params.rgPm);
    if (!rgMatch) {
      res.status(400).json({ error: 'Informe um RG PM válido.' });
      return;
    }
    const all = (db.prepare('SELECT * FROM militares').all() as Array<Record<string, unknown>>).map(mapMilitarRow);
    const found = all.find((m) => rgPmMatchKey(m.rgPm) === rgMatch);
    if (!found) {
      res.status(404).json({ error: `Nenhum militar encontrado com RG PM ${req.params.rgPm}.` });
      return;
    }
    syncMilitarLocalArchive(found.id);
    const folderName = buildMilitarFolderName(found);
    res.json({
      militar: found,
      folderName,
      subfolders: [
        'DADOS FUNCIONAIS',
        'FOLHAS DE ALTERAÇÕES',
        'ELOGIOS',
        'PUNIÇÕES DISCIPLINARES',
        'OUTRAS ALTERAÇÕES',
        'EXTRATOS GERADOS',
      ],
    });
  });

  // --- FÉRIAS, LICENÇA PRÊMIO & AVERBAÇÕES MODULE ---
  function mapVacationRow(r: Record<string, unknown>): VacationRecord {
    return {
      id: String(r.id),
      militarId: String(r.militarId),
      documentId: r.documentId ? String(r.documentId) : null,
      periodStart: String(r.periodStart || ''),
      periodEnd: String(r.periodEnd || ''),
      situation: String(r.situation || 'NADA_CONSTA'),
      bulletinNumber: String(r.bulletinNumber || ''),
      startDate: String(r.startDate || ''),
      daysTotal: Number(r.daysTotal ?? 30),
      daysEnjoyed: Number(r.daysEnjoyed ?? 0),
      notes: String(r.notes || ''),
      needsReview: Boolean(r.needsReview),
      verified: Boolean(r.verified),
      createdAt: String(r.createdAt),
      updatedAt: String(r.updatedAt),
    };
  }

  function mapQuinquenioRow(r: Record<string, unknown>): LicensePremiumQuinquenio {
    let enjoyments: LicensePremiumEnjoyment[] = [];
    try {
      const parsed = JSON.parse(String(r.enjoymentsJson || '[]'));
      if (Array.isArray(parsed)) enjoyments = parsed;
    } catch {
      enjoyments = [];
    }
    return {
      id: String(r.id),
      militarId: String(r.militarId),
      documentId: r.documentId ? String(r.documentId) : null,
      periodStart: String(r.periodStart || ''),
      periodEnd: String(r.periodEnd || ''),
      concessionBulletin: String(r.concessionBulletin || ''),
      grantedDays: Number(r.grantedDays ?? 90),
      enjoyments,
      notes: String(r.notes || ''),
      needsReview: Boolean(r.needsReview),
      verified: Boolean(r.verified),
      createdAt: String(r.createdAt),
      updatedAt: String(r.updatedAt),
    };
  }

  function mapAverbacaoRow(r: Record<string, unknown>): AverbacaoRecord {
    return {
      id: String(r.id),
      militarId: String(r.militarId),
      documentId: r.documentId ? String(r.documentId) : null,
      description: String(r.description || ''),
      origin: String(r.origin || ''),
      years: Number(r.years ?? 0),
      months: Number(r.months ?? 0),
      days: Number(r.days ?? 0),
      bulletinNumber: String(r.bulletinNumber || ''),
      notes: String(r.notes || ''),
      verified: Boolean(r.verified),
      createdAt: String(r.createdAt),
      updatedAt: String(r.updatedAt),
    };
  }

  function normalizePeriodDateKey(raw: string): string {
    const parsed = parseBrDate(raw);
    if (parsed) return formatDateDDMMYYYY(parsed);
    return String(raw || '').trim().toLowerCase();
  }

  function sortChronoByStartDate<T extends { periodStart: string }>(items: T[]): T[] {
    return [...items].sort((a, b) => {
      const da = parseBrDate(a.periodStart)?.getTime() ?? 0;
      const dbTime = parseBrDate(b.periodStart)?.getTime() ?? 0;
      return da - dbTime;
    });
  }

  function getOrCreateCertCounter(year: number): { year: number; lastNumber: number; unitSuffix: string } {
    const existing = db
      .prepare('SELECT year, lastNumber, unitSuffix FROM certificate_counters WHERE year = ?')
      .get(year) as { year: number; lastNumber: number; unitSuffix: string } | undefined;
    if (existing) return existing;

    const prevRow = db
      .prepare('SELECT unitSuffix FROM certificate_counters ORDER BY year DESC LIMIT 1')
      .get() as { unitSuffix: string } | undefined;
    const suffix = prevRow?.unitSuffix || DEFAULT_CERTIFICATE_UNIT_SUFFIX;
    const now = new Date().toISOString();
    db.prepare(
      'INSERT INTO certificate_counters (year, lastNumber, unitSuffix, updatedAt) VALUES (?, 0, ?, ?)'
    ).run(year, suffix, now);
    return { year, lastNumber: 0, unitSuffix: suffix };
  }

  app.get('/api/vacations/certificate-counter', requireAuth, (req, res) => {
    const year = Number(req.query.year) || new Date().getFullYear();
    const row = getOrCreateCertCounter(year);
    res.json({
      year: row.year,
      lastNumber: row.lastNumber,
      nextNumber: row.lastNumber + 1,
      unitSuffix: row.unitSuffix || DEFAULT_CERTIFICATE_UNIT_SUFFIX,
    });
  });

  app.patch(
    '/api/vacations/certificate-counter',
    requireAuth,
    requireRole(['administrador', 'operador']),
    (req: AuthenticatedRequest, res) => {
      const b = req.body as { year?: number; lastNumber?: number; unitSuffix?: string };
      const year = Number(b.year) || new Date().getFullYear();
      const current = getOrCreateCertCounter(year);
      const nextLast =
        b.lastNumber !== undefined ? Math.max(0, Math.floor(Number(b.lastNumber) || 0)) : current.lastNumber;
      const nextSuffix =
        b.unitSuffix !== undefined
          ? b.unitSuffix.trim().replace(/^\/+|\/+$/g, '') || DEFAULT_CERTIFICATE_UNIT_SUFFIX
          : current.unitSuffix;
      const now = new Date().toISOString();

      db.prepare(
        'UPDATE certificate_counters SET lastNumber = ?, unitSuffix = ?, updatedAt = ? WHERE year = ?'
      ).run(nextLast, nextSuffix, now, year);

      writeAuditLog({
        userId: req.user!.id,
        userName: req.user!.fullName,
        userRole: req.user!.role,
        action: 'UPDATE_CERTIFICATE_COUNTER',
        entityType: 'certificate_counter',
        entityId: String(year),
        details: `Ajustou contador de Certidão (${year}): última nº ${nextLast}, próxima nº ${nextLast + 1} (${nextSuffix}).`,
      });

      res.json({
        year,
        lastNumber: nextLast,
        nextNumber: nextLast + 1,
        unitSuffix: nextSuffix,
      });
    }
  );

  app.get('/api/vacations/:militarId', requireAuth, (req, res) => {
    const { militarId } = req.params;
    const mRow = db.prepare('SELECT * FROM militares WHERE id = ?').get(militarId) as
      | Record<string, unknown>
      | undefined;
    if (!mRow) {
      res.status(404).json({ error: 'Militar não encontrado.' });
      return;
    }

    const militar = mapMilitarRow(mRow);
    const vacations = sortChronoByStartDate(
      (
        db
          .prepare('SELECT * FROM vacation_records WHERE militarId = ? ORDER BY createdAt ASC')
          .all(militarId) as Array<Record<string, unknown>>
      ).map(mapVacationRow)
    );
    const quinquenios = sortChronoByStartDate(
      (
        db
          .prepare('SELECT * FROM license_premium_quinquenios WHERE militarId = ? ORDER BY createdAt ASC')
          .all(militarId) as Array<Record<string, unknown>>
      ).map(mapQuinquenioRow)
    );
    const averbacoes = (
      db
        .prepare('SELECT * FROM averbacao_records WHERE militarId = ? ORDER BY createdAt ASC')
        .all(militarId) as Array<Record<string, unknown>>
    ).map(mapAverbacaoRow);

    const extracts = (
      db
        .prepare('SELECT * FROM vacation_lp_extracts WHERE militarId = ? ORDER BY createdAt DESC')
        .all(militarId) as Array<Record<string, unknown>>
    ).map((e) => ({
      ...e,
      headerLines: (() => {
        try {
          return JSON.parse(String(e.headerLinesJson || '[]'));
        } catch {
          return [];
        }
      })(),
    }));

    const documents = db
      .prepare(
        `SELECT id, originalFilename, documentType, reviewStatus, aiNotes, createdAt
         FROM imported_documents
         WHERE militarId = ? AND documentType IN ('lp_ferias_base', 'folha_ferias', 'folha_licenca_premio', 'folha_averbacao', 'folha_ferias_lp_auto')
         ORDER BY createdAt DESC`
      )
      .all(militarId);

    res.json({ militar, vacations, quinquenios, averbacoes, extracts, documents });
  });

  app.post(
    '/api/vacations/import',
    requireAuth,
    requireRole(['administrador', 'operador']),
    upload.array('files', 10),
    async (req: AuthenticatedRequest, res) => {
      const uploadedFiles = (req.files as Express.Multer.File[]) || [];
      if (uploadedFiles.length === 0) {
        res.status(400).json({ error: 'Selecione ao menos um arquivo (PDF, DOCX, DOC ou imagem).' });
        return;
      }

      const rawScope = String((req.body as Record<string, string>).documentScope || 'folha_ferias_lp_auto');
      const documentScope: VacationDocScope =
        rawScope === 'lp_ferias_base' ||
        rawScope === 'folha_ferias' ||
        rawScope === 'folha_licenca_premio' ||
        rawScope === 'folha_averbacao'
          ? rawScope
          : 'folha_ferias_lp_auto';
      const targetMilitarId = String((req.body as Record<string, string>).militarId || '').trim() || null;
      const autoCreateMilitar = String((req.body as Record<string, string>).autoCreateMilitar ?? 'true') !== 'false';

      const allMilitares = (
        db.prepare('SELECT * FROM militares').all() as Array<Record<string, unknown>>
      ).map(mapMilitarRow);

      const results: Array<Record<string, unknown>> = [];

      for (const file of uploadedFiles) {
        const docId = randomUUID();
        const now = new Date().toISOString();

        try {
          const parsed = await analyzeVacationLpDocument({
            filePath: file.path,
            mimeType: file.mimetype,
            originalFilename: file.originalname,
            documentScope,
          });

          let matchedMilitar: Militar | undefined;
          let militarAutoCreated = false;
          if (targetMilitarId) {
            matchedMilitar = allMilitares.find((m) => m.id === targetMilitarId);
          }
          if (!matchedMilitar && parsed.detectedRgPm) {
            const detKey = rgPmMatchKey(parsed.detectedRgPm);
            if (detKey) {
              matchedMilitar = allMilitares.find((m) => rgPmMatchKey(m.rgPm) === detKey);
            }
          }
          if (!matchedMilitar && parsed.detectedMatricula) {
            matchedMilitar = allMilitares.find(
              (m) => m.matricula && m.matricula.trim() === parsed.detectedMatricula.trim()
            );
          }

          if (
            !matchedMilitar &&
            autoCreateMilitar &&
            parsed.detectedName &&
            (parsed.detectedRgPm || parsed.detectedMatricula)
          ) {
            const newId = randomUUID();
            const rgToSave = parsed.detectedRgPm || `MAT-${parsed.detectedMatricula}`;
            db.prepare(`
              INSERT INTO militares (
                id, rgPm, matricula, fullName, rank, inclusionDate, inclusionBulletin,
                upm, behavior, functionalStatus, notes, tercoConstitucionalNote, folderId, archived, createdAt, updatedAt
              ) VALUES (?, ?, ?, ?, ?, ?, '', ?, 'Bom', 'Ativo', ?, ?, NULL, 0, ?, ?)
            `).run(
              newId,
              rgToSave,
              parsed.detectedMatricula || '',
              parsed.detectedName,
              parsed.detectedRank || 'Sd PM',
              parsed.detectedInclusionDate || '',
              parsed.detectedUpm || '',
              'Cadastro criado automaticamente pela IA na importação de Férias/Licença Prêmio.',
              parsed.tercoNote || '',
              now,
              now
            );
            matchedMilitar = mapMilitarRow(
              db.prepare('SELECT * FROM militares WHERE id = ?').get(newId) as Record<string, unknown>
            );
            allMilitares.push(matchedMilitar);
            militarAutoCreated = true;
          }

          const updatedFields: string[] = [];
          if (matchedMilitar && !militarAutoCreated) {
            const nextMat = !matchedMilitar.matricula?.trim() && parsed.detectedMatricula
              ? parsed.detectedMatricula
              : matchedMilitar.matricula || '';
            const nextInc = !matchedMilitar.inclusionDate?.trim() && parsed.detectedInclusionDate
              ? parsed.detectedInclusionDate
              : matchedMilitar.inclusionDate;
            const nextRank = !matchedMilitar.rank?.trim() && parsed.detectedRank
              ? parsed.detectedRank
              : matchedMilitar.rank;
            const nextUpm = !matchedMilitar.upm?.trim() && parsed.detectedUpm
              ? parsed.detectedUpm
              : matchedMilitar.upm;
            const nextTerco =
              !matchedMilitar.tercoConstitucionalNote?.trim() && parsed.tercoNote
                ? parsed.tercoNote
                : matchedMilitar.tercoConstitucionalNote || '';

            if (nextMat !== (matchedMilitar.matricula || '')) updatedFields.push('Matrícula');
            if (nextInc !== matchedMilitar.inclusionDate) updatedFields.push('Inclusão');
            if (nextRank !== matchedMilitar.rank) updatedFields.push('Posto/Grad.');
            if (nextUpm !== matchedMilitar.upm) updatedFields.push('UPM');

            if (updatedFields.length > 0 || nextTerco !== (matchedMilitar.tercoConstitucionalNote || '')) {
              db.prepare(`
                UPDATE militares SET matricula = ?, inclusionDate = ?, rank = ?, upm = ?, tercoConstitucionalNote = ?, updatedAt = ?
                WHERE id = ?
              `).run(nextMat, nextInc, nextRank, nextUpm, nextTerco, now, matchedMilitar.id);
              matchedMilitar = mapMilitarRow(
                db.prepare('SELECT * FROM militares WHERE id = ?').get(matchedMilitar.id) as Record<string, unknown>
              );
            }
          }

          db.prepare(`
            INSERT INTO imported_documents (
              id, militarId, originalFilename, mimeType, fileSize, storedPath, documentType,
              extractedText, detectedName, detectedRgPm, detectedRank,
              detectedInclusionDate, detectedBulletin, detectedUpm, detectedBehavior,
              yearsWithNoAlterationsJson, discrepanciesJson, aiNotes,
              reviewStatus, reviewNotes, uploadedBy, createdAt, updatedAt
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, '', ?, '', '[]', '[]', ?, ?, ?, ?, ?, ?)
          `).run(
            docId,
            matchedMilitar?.id ?? null,
            file.originalname,
            file.mimetype,
            file.size,
            path.basename(file.path),
            documentScope,
            parsed.extractedText,
            parsed.detectedName,
            parsed.detectedRgPm,
            parsed.detectedRank,
            parsed.detectedInclusionDate,
            parsed.detectedUpm,
            parsed.aiNotes,
            matchedMilitar ? 'conferido' : 'pendente_conferencia',
            matchedMilitar
              ? 'Leitura de Férias/Licença Prêmio processada pela IA.'
              : 'Militar não identificado automaticamente; vincule manualmente.',
            req.user!.fullName,
            now,
            now
          );

          let vacationsAdded = 0;
          let vacationsUpdated = 0;
          let vacationsSkipped = 0;
          let quinqueniosAdded = 0;
          let quinqueniosUpdated = 0;
          let averbacoesAdded = 0;

          if (matchedMilitar) {
            // Merge Férias
            const existingVacs = (
              db
                .prepare('SELECT * FROM vacation_records WHERE militarId = ?')
                .all(matchedMilitar.id) as Array<Record<string, unknown>>
            ).map(mapVacationRow);

            const insVac = db.prepare(`
              INSERT INTO vacation_records (
                id, militarId, documentId, periodStart, periodEnd, situation,
                bulletinNumber, startDate, daysTotal, daysEnjoyed, notes, needsReview, verified, createdAt, updatedAt
              ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)
            `);
            const updVac = db.prepare(`
              UPDATE vacation_records SET
                documentId = ?, situation = ?, bulletinNumber = ?, startDate = ?, daysTotal = ?, daysEnjoyed = ?, notes = ?, updatedAt = ?
              WHERE id = ?
            `);

            for (const v of parsed.vacations) {
              const pKey = `${normalizePeriodDateKey(v.periodStart)}|${normalizePeriodDateKey(v.periodEnd)}`;
              const existing = existingVacs.find(
                (ex) => `${normalizePeriodDateKey(ex.periodStart)}|${normalizePeriodDateKey(ex.periodEnd)}` === pKey
              );

              if (!existing) {
                insVac.run(
                  randomUUID(),
                  matchedMilitar.id,
                  docId,
                  v.periodStart,
                  v.periodEnd,
                  v.situation,
                  v.bulletinNumber,
                  v.startDate,
                  v.daysTotal,
                  v.daysEnjoyed,
                  v.notes,
                  v.needsReview ? 1 : 0,
                  now,
                  now
                );
                vacationsAdded += 1;
              } else {
                const existingPending =
                  existing.situation === 'NADA_CONSTA' || existing.situation === 'PENDENTE';
                const incomingHasDetails =
                  v.situation === 'GOZADA' ||
                  v.situation === 'PARCIAL' ||
                  (Boolean(v.bulletinNumber) && v.bulletinNumber.toLowerCase() !== 'nada consta');

                if (existingPending && incomingHasDetails) {
                  updVac.run(
                    docId,
                    v.situation,
                    v.bulletinNumber,
                    v.startDate,
                    v.daysTotal,
                    v.daysEnjoyed,
                    v.notes || existing.notes,
                    now,
                    existing.id
                  );
                  vacationsUpdated += 1;
                } else {
                  vacationsSkipped += 1;
                }
              }
            }

            // Merge Licença Prêmio Quinquênios
            const existingQuinqs = (
              db
                .prepare('SELECT * FROM license_premium_quinquenios WHERE militarId = ?')
                .all(matchedMilitar.id) as Array<Record<string, unknown>>
            ).map(mapQuinquenioRow);

            const insQuinq = db.prepare(`
              INSERT INTO license_premium_quinquenios (
                id, militarId, documentId, periodStart, periodEnd, concessionBulletin,
                grantedDays, enjoymentsJson, notes, needsReview, verified, createdAt, updatedAt
              ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)
            `);
            const updQuinq = db.prepare(`
              UPDATE license_premium_quinquenios SET
                concessionBulletin = ?, grantedDays = ?, enjoymentsJson = ?, updatedAt = ?
              WHERE id = ?
            `);

            for (const q of parsed.quinquenios) {
              const qKey = `${normalizePeriodDateKey(q.periodStart)}|${normalizePeriodDateKey(q.periodEnd)}`;
              const existing = existingQuinqs.find(
                (ex) => `${normalizePeriodDateKey(ex.periodStart)}|${normalizePeriodDateKey(ex.periodEnd)}` === qKey
              );

              if (!existing) {
                insQuinq.run(
                  randomUUID(),
                  matchedMilitar.id,
                  docId,
                  q.periodStart,
                  q.periodEnd,
                  q.concessionBulletin,
                  q.grantedDays,
                  JSON.stringify(q.enjoyments),
                  q.notes,
                  q.needsReview ? 1 : 0,
                  now,
                  now
                );
                quinqueniosAdded += 1;
              } else {
                const mergedEnjoyments = [...existing.enjoyments];
                let changed = false;

                for (const ej of q.enjoyments) {
                  const ejKey = `${ej.days}|${normalizePeriodDateKey(ej.startDate)}|${extractBulletinMatchKey(ej.bulletin)}`;
                  const already = mergedEnjoyments.some(
                    (exEj) =>
                      `${exEj.days}|${normalizePeriodDateKey(exEj.startDate)}|${extractBulletinMatchKey(exEj.bulletin)}` ===
                      ejKey
                  );
                  if (!already) {
                    mergedEnjoyments.push(ej);
                    changed = true;
                  }
                }

                const nextConcession =
                  !existing.concessionBulletin.trim() && q.concessionBulletin.trim()
                    ? q.concessionBulletin.trim()
                    : existing.concessionBulletin;
                const nextGranted = Math.max(existing.grantedDays, q.grantedDays);
                if (nextConcession !== existing.concessionBulletin || nextGranted !== existing.grantedDays) {
                  changed = true;
                }

                if (changed) {
                  updQuinq.run(
                    nextConcession,
                    nextGranted,
                    JSON.stringify(mergedEnjoyments),
                    now,
                    existing.id
                  );
                  quinqueniosUpdated += 1;
                }
              }
            }

            // Merge Averbações
            const existingAvs = (
              db
                .prepare('SELECT * FROM averbacao_records WHERE militarId = ?')
                .all(matchedMilitar.id) as Array<Record<string, unknown>>
            ).map(mapAverbacaoRow);

            const insAv = db.prepare(`
              INSERT INTO averbacao_records (
                id, militarId, documentId, description, origin, years, months, days,
                bulletinNumber, notes, verified, createdAt, updatedAt
              ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)
            `);

            for (const av of parsed.averbacoes) {
              const avKey = `${stripAccentsLower(av.description)}|${av.years}|${av.months}|${av.days}`;
              const already = existingAvs.some(
                (ex) => `${stripAccentsLower(ex.description)}|${ex.years}|${ex.months}|${ex.days}` === avKey
              );
              if (!already) {
                insAv.run(
                  randomUUID(),
                  matchedMilitar.id,
                  docId,
                  av.description,
                  av.origin,
                  av.years,
                  av.months,
                  av.days,
                  av.bulletinNumber,
                  av.notes,
                  now,
                  now
                );
                averbacoesAdded += 1;
              }
            }

            writeAuditLog({
              userId: req.user!.id,
              userName: req.user!.fullName,
              userRole: req.user!.role,
              militarId: matchedMilitar.id,
              action: 'IMPORT_VACATION_LP',
              entityType: 'document',
              entityId: docId,
              details: `Importou ${file.originalname} (${documentScope}) para Férias/LP (+${vacationsAdded} férias, ${vacationsUpdated} atualizadas, +${quinqueniosAdded} qüinqüênios, +${averbacoesAdded} averbações).`,
            });
          }

          results.push({
            documentId: docId,
            filename: file.originalname,
            militarId: matchedMilitar?.id ?? null,
            militarName: matchedMilitar?.fullName ?? null,
            militarRank: matchedMilitar?.rank ?? null,
            militarRgPm: matchedMilitar?.rgPm ?? null,
            militarMatricula: matchedMilitar?.matricula ?? parsed.detectedMatricula ?? '',
            militarAutoCreated,
            updatedFields,
            vacationsAdded,
            vacationsUpdated,
            vacationsSkipped,
            quinqueniosAdded,
            quinqueniosUpdated,
            averbacoesAdded,
            detected: {
              name: parsed.detectedName,
              rgPm: parsed.detectedRgPm,
              matricula: parsed.detectedMatricula,
              rank: parsed.detectedRank,
              inclusionDate: parsed.detectedInclusionDate,
              upm: parsed.detectedUpm,
            },
            aiNotes: parsed.aiNotes,
          });
        } catch (err) {
          results.push({
            documentId: docId,
            filename: file.originalname,
            militarId: targetMilitarId,
            aiError: err instanceof Error ? err.message : 'Erro na leitura da folha.',
          });
        }
      }

      res.json({ results });
    }
  );

  // Manual CRUD for Férias
  app.post('/api/vacations/ferias', requireAuth, requireRole(['administrador', 'operador']), (req: AuthenticatedRequest, res) => {
    const b = req.body as Record<string, unknown>;
    const militarId = String(b.militarId || '').trim();
    if (!militarId) {
      res.status(400).json({ error: 'Militar obrigatório.' });
      return;
    }
    const id = randomUUID();
    const now = new Date().toISOString();
    db.prepare(`
      INSERT INTO vacation_records (
        id, militarId, documentId, periodStart, periodEnd, situation,
        bulletinNumber, startDate, daysTotal, daysEnjoyed, notes, needsReview, verified, createdAt, updatedAt
      ) VALUES (?, ?, NULL, ?, ?, ?, ?, ?, ?, ?, ?, 0, 1, ?, ?)
    `).run(
      id,
      militarId,
      String(b.periodStart || '').trim(),
      String(b.periodEnd || '').trim(),
      String(b.situation || 'NADA_CONSTA').trim(),
      String(b.bulletinNumber || '').trim(),
      String(b.startDate || '').trim(),
      Number(b.daysTotal ?? 30),
      Number(b.daysEnjoyed ?? 0),
      String(b.notes || '').trim(),
      now,
      now
    );
    const created = db.prepare('SELECT * FROM vacation_records WHERE id = ?').get(id) as Record<string, unknown>;
    res.status(201).json({ vacation: mapVacationRow(created) });
  });

  app.patch('/api/vacations/ferias/:id', requireAuth, requireRole(['administrador', 'operador']), (req, res) => {
    const existing = db.prepare('SELECT * FROM vacation_records WHERE id = ?').get(req.params.id) as
      | Record<string, unknown>
      | undefined;
    if (!existing) {
      res.status(404).json({ error: 'Registro de férias não encontrado.' });
      return;
    }
    const b = req.body as Record<string, unknown>;
    const now = new Date().toISOString();
    db.prepare(`
      UPDATE vacation_records SET
        periodStart = ?, periodEnd = ?, situation = ?, bulletinNumber = ?,
        startDate = ?, daysTotal = ?, daysEnjoyed = ?, notes = ?, updatedAt = ?
      WHERE id = ?
    `).run(
      b.periodStart !== undefined ? String(b.periodStart).trim() : String(existing.periodStart),
      b.periodEnd !== undefined ? String(b.periodEnd).trim() : String(existing.periodEnd),
      b.situation !== undefined ? String(b.situation).trim() : String(existing.situation),
      b.bulletinNumber !== undefined ? String(b.bulletinNumber).trim() : String(existing.bulletinNumber),
      b.startDate !== undefined ? String(b.startDate).trim() : String(existing.startDate),
      b.daysTotal !== undefined ? Number(b.daysTotal) : Number(existing.daysTotal),
      b.daysEnjoyed !== undefined ? Number(b.daysEnjoyed) : Number(existing.daysEnjoyed),
      b.notes !== undefined ? String(b.notes).trim() : String(existing.notes),
      now,
      req.params.id
    );
    const updated = db.prepare('SELECT * FROM vacation_records WHERE id = ?').get(req.params.id) as Record<string, unknown>;
    res.json({ vacation: mapVacationRow(updated) });
  });

  app.delete('/api/vacations/ferias/:id', requireAuth, requireRole(['administrador', 'operador']), (req, res) => {
    db.prepare('DELETE FROM vacation_records WHERE id = ?').run(req.params.id);
    res.json({ ok: true });
  });

  // Manual CRUD for Licença Prêmio Quinquênios
  app.post('/api/vacations/quinquenios', requireAuth, requireRole(['administrador', 'operador']), (req, res) => {
    const b = req.body as Record<string, unknown>;
    const militarId = String(b.militarId || '').trim();
    if (!militarId) {
      res.status(400).json({ error: 'Militar obrigatório.' });
      return;
    }
    const id = randomUUID();
    const now = new Date().toISOString();
    const enjoyments = Array.isArray(b.enjoyments) ? b.enjoyments : [];
    db.prepare(`
      INSERT INTO license_premium_quinquenios (
        id, militarId, documentId, periodStart, periodEnd, concessionBulletin,
        grantedDays, enjoymentsJson, notes, needsReview, verified, createdAt, updatedAt
      ) VALUES (?, ?, NULL, ?, ?, ?, ?, ?, ?, 0, 1, ?, ?)
    `).run(
      id,
      militarId,
      String(b.periodStart || '').trim(),
      String(b.periodEnd || '').trim(),
      String(b.concessionBulletin || '').trim(),
      Number(b.grantedDays ?? 90),
      JSON.stringify(enjoyments),
      String(b.notes || '').trim(),
      now,
      now
    );
    const created = db.prepare('SELECT * FROM license_premium_quinquenios WHERE id = ?').get(id) as Record<string, unknown>;
    res.status(201).json({ quinquenio: mapQuinquenioRow(created) });
  });

  app.patch('/api/vacations/quinquenios/:id', requireAuth, requireRole(['administrador', 'operador']), (req, res) => {
    const existing = db.prepare('SELECT * FROM license_premium_quinquenios WHERE id = ?').get(req.params.id) as
      | Record<string, unknown>
      | undefined;
    if (!existing) {
      res.status(404).json({ error: 'Qüinqüênio não encontrado.' });
      return;
    }
    const b = req.body as Record<string, unknown>;
    const now = new Date().toISOString();
    db.prepare(`
      UPDATE license_premium_quinquenios SET
        periodStart = ?, periodEnd = ?, concessionBulletin = ?, grantedDays = ?,
        enjoymentsJson = ?, notes = ?, updatedAt = ?
      WHERE id = ?
    `).run(
      b.periodStart !== undefined ? String(b.periodStart).trim() : String(existing.periodStart),
      b.periodEnd !== undefined ? String(b.periodEnd).trim() : String(existing.periodEnd),
      b.concessionBulletin !== undefined ? String(b.concessionBulletin).trim() : String(existing.concessionBulletin),
      b.grantedDays !== undefined ? Number(b.grantedDays) : Number(existing.grantedDays),
      b.enjoyments !== undefined ? JSON.stringify(b.enjoyments) : String(existing.enjoymentsJson),
      b.notes !== undefined ? String(b.notes).trim() : String(existing.notes),
      now,
      req.params.id
    );
    const updated = db.prepare('SELECT * FROM license_premium_quinquenios WHERE id = ?').get(req.params.id) as Record<string, unknown>;
    res.json({ quinquenio: mapQuinquenioRow(updated) });
  });

  app.delete('/api/vacations/quinquenios/:id', requireAuth, requireRole(['administrador', 'operador']), (req, res) => {
    db.prepare('DELETE FROM license_premium_quinquenios WHERE id = ?').run(req.params.id);
    res.json({ ok: true });
  });

  // Manual CRUD for Averbações
  app.post('/api/vacations/averbacoes', requireAuth, requireRole(['administrador', 'operador']), (req, res) => {
    const b = req.body as Record<string, unknown>;
    const militarId = String(b.militarId || '').trim();
    if (!militarId) {
      res.status(400).json({ error: 'Militar obrigatório.' });
      return;
    }
    const id = randomUUID();
    const now = new Date().toISOString();
    db.prepare(`
      INSERT INTO averbacao_records (
        id, militarId, documentId, description, origin, years, months, days,
        bulletinNumber, notes, verified, createdAt, updatedAt
      ) VALUES (?, ?, NULL, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)
    `).run(
      id,
      militarId,
      String(b.description || 'Tempo Averbado').trim(),
      String(b.origin || '').trim(),
      Math.max(0, Number(b.years ?? 0)),
      Math.max(0, Number(b.months ?? 0)),
      Math.max(0, Number(b.days ?? 0)),
      String(b.bulletinNumber || '').trim(),
      String(b.notes || '').trim(),
      now,
      now
    );
    const created = db.prepare('SELECT * FROM averbacao_records WHERE id = ?').get(id) as Record<string, unknown>;
    res.status(201).json({ averbacao: mapAverbacaoRow(created) });
  });

  app.patch('/api/vacations/averbacoes/:id', requireAuth, requireRole(['administrador', 'operador']), (req, res) => {
    const existing = db.prepare('SELECT * FROM averbacao_records WHERE id = ?').get(req.params.id) as
      | Record<string, unknown>
      | undefined;
    if (!existing) {
      res.status(404).json({ error: 'Averbação não encontrada.' });
      return;
    }
    const b = req.body as Record<string, unknown>;
    const now = new Date().toISOString();
    db.prepare(`
      UPDATE averbacao_records SET
        description = ?, origin = ?, years = ?, months = ?, days = ?, bulletinNumber = ?, notes = ?, updatedAt = ?
      WHERE id = ?
    `).run(
      b.description !== undefined ? String(b.description).trim() : String(existing.description),
      b.origin !== undefined ? String(b.origin).trim() : String(existing.origin),
      b.years !== undefined ? Math.max(0, Number(b.years)) : Number(existing.years),
      b.months !== undefined ? Math.max(0, Number(b.months)) : Number(existing.months),
      b.days !== undefined ? Math.max(0, Number(b.days)) : Number(existing.days),
      b.bulletinNumber !== undefined ? String(b.bulletinNumber).trim() : String(existing.bulletinNumber),
      b.notes !== undefined ? String(b.notes).trim() : String(existing.notes),
      now,
      req.params.id
    );
    const updated = db.prepare('SELECT * FROM averbacao_records WHERE id = ?').get(req.params.id) as Record<string, unknown>;
    res.json({ averbacao: mapAverbacaoRow(updated) });
  });

  app.delete('/api/vacations/averbacoes/:id', requireAuth, requireRole(['administrador', 'operador']), (req, res) => {
    db.prepare('DELETE FROM averbacao_records WHERE id = ?').run(req.params.id);
    res.json({ ok: true });
  });

  // Generate Official Extrato de Férias e Licença Prêmio (PDF + DOCX)
  app.post('/api/vacations/extracts/generate', requireAuth, requireRole(['administrador', 'operador']), async (req: AuthenticatedRequest, res) => {
    const b = req.body as {
      militarId?: string;
      headerLines?: string[];
      divisionLabel?: string;
      certificateNumber?: number;
      certificateYear?: number;
      certificateUnitSuffix?: string;
      referenceDate?: string;
      unitLocation?: string;
      locationDate?: string;
      tercoNote?: string;
      commanderName?: string;
      commanderRank?: string;
      commanderRgPm?: string;
      commanderTitle?: string;
      drafterName?: string;
      drafterRank?: string;
      drafterRgPm?: string;
      drafterTitle?: string;
      drafterUnitTag?: string;
    };

    const militarId = String(b.militarId || '').trim();
    const mRow = db.prepare('SELECT * FROM militares WHERE id = ?').get(militarId) as
      | Record<string, unknown>
      | undefined;
    if (!mRow) {
      res.status(404).json({ error: 'Militar não encontrado.' });
      return;
    }
    const militar = mapMilitarRow(mRow);
    const settings = getSystemSettings();

    const vacations = sortChronoByStartDate(
      (
        db
          .prepare('SELECT * FROM vacation_records WHERE militarId = ?')
          .all(militarId) as Array<Record<string, unknown>>
      ).map(mapVacationRow)
    );
    const quinquenios = sortChronoByStartDate(
      (
        db
          .prepare('SELECT * FROM license_premium_quinquenios WHERE militarId = ?')
          .all(militarId) as Array<Record<string, unknown>>
      ).map(mapQuinquenioRow)
    );
    const averbacoes = (
      db
        .prepare('SELECT * FROM averbacao_records WHERE militarId = ?')
        .all(militarId) as Array<Record<string, unknown>>
    ).map(mapAverbacaoRow);

    const prevVer = (
      db
        .prepare('SELECT COALESCE(MAX(version), 0) as maxVer FROM vacation_lp_extracts WHERE militarId = ?')
        .get(militarId) as { maxVer: number }
    ).maxVer;
    const version = prevVer + 1;
    const extractId = randomUUID();

    const referenceDate = b.referenceDate?.trim() || formatDateDDMMYYYY(new Date());
    const parsedRef = parseBrDate(referenceDate);
    const certYear = Number(b.certificateYear) || parsedRef?.getFullYear() || new Date().getFullYear();
    const counterRow = getOrCreateCertCounter(certYear);
    const certNumber =
      b.certificateNumber !== undefined && Number(b.certificateNumber) > 0
        ? Math.floor(Number(b.certificateNumber))
        : counterRow.lastNumber + 1;
    const certUnitSuffix =
      (b.certificateUnitSuffix !== undefined
        ? b.certificateUnitSuffix.trim().replace(/^\/+|\/+$/g, '')
        : counterRow.unitSuffix) || DEFAULT_CERTIFICATE_UNIT_SUFFIX;
    const certificateCode = `CERTIDÃO nº  ${String(certNumber).padStart(2, '0')}/${certUnitSuffix}/${certYear}`;

    const headerLines =
      Array.isArray(b.headerLines) && b.headerLines.length > 0
        ? b.headerLines
        : [
            settings.institutionHeaderLine2 || '6° COMANDO REGIONAL',
            settings.institutionHeaderLine3 || '17°BPM MIRASSOL D’OESTE',
            '2º PELOTÃO DE RIO BRANCO',
            'NPM DE SALTO DO CÉU',
          ];

    const divisionLabel = b.divisionLabel?.trim() || settings.institutionHeaderLine4 || 'DIVISÃO ADMINISTRATIVA';
    const locationDate = b.locationDate?.trim() || formatTodayPtBr();
    const unitLocation = b.unitLocation?.trim() || settings.unitLocation;
    const tercoNote =
      b.tercoNote?.trim() ||
      militar.tercoConstitucionalNote?.trim() ||
      DEFAULT_TERCO_CONSTITUCIONAL_NOTE;

    const commanderName = b.commanderName?.trim() || settings.commanderName;
    const commanderRank = b.commanderRank?.trim() || settings.commanderRank;
    const commanderRgPm = b.commanderRgPm?.trim() || settings.commanderRgPm;
    const commanderTitle = b.commanderTitle?.trim() || settings.commanderTitle;

    const drafterName = b.drafterName?.trim() || req.user!.fullName;
    const drafterRank = b.drafterRank?.trim() || req.user!.rank;
    const drafterRgPm = b.drafterRgPm !== undefined ? b.drafterRgPm.trim() : req.user!.rgPm || '';
    const drafterTitle =
      b.drafterTitle !== undefined
        ? b.drafterTitle.trim()
        : req.user!.functionalTitle || 'Auxiliar Administrativo – NPM de Salto do Céu';
    const drafterUnitTag = b.drafterUnitTag?.trim() || '';

    const generated = await generateVacationLpFiles({
      extractId,
      militar,
      vacations,
      quinquenios,
      averbacoes,
      headerLines,
      divisionLabel,
      certificateCode,
      referenceDate,
      unitLocation,
      locationDate,
      tercoNote,
      commanderName,
      commanderRank,
      commanderRgPm,
      commanderTitle,
      drafterName,
      drafterRank,
      drafterRgPm,
      drafterTitle,
      drafterUnitTag,
      outputDir: EXPORTS_DIR,
    });

    const now = new Date().toISOString();
    const title = `Certidão nº ${String(certNumber).padStart(2, '0')}/${certYear} – ${militar.rank} ${militar.fullName}`;
    const svc = calculateServiceTime(militar.inclusionDate, referenceDate, averbacoes);

    db.prepare(`
      INSERT INTO vacation_lp_extracts (
        id, militarId, version, certificateNumber, certificateYear, certificateCode,
        title, referenceDate, locationDate, headerLinesJson,
        serviceTimeFormatted, effectiveTimeFormatted, averbadoTimeFormatted, tercoNote,
        commanderName, commanderRank, commanderRgPm, commanderTitle,
        drafterName, drafterRank, drafterRgPm, drafterTitle,
        pdfPath, docxPath, snapshotJson, generatedBy, createdAt
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      extractId,
      militarId,
      version,
      certNumber,
      certYear,
      certificateCode,
      title,
      referenceDate,
      locationDate,
      JSON.stringify(headerLines),
      svc.formattedTotal,
      svc.formattedEffective,
      svc.formattedAverbado,
      tercoNote,
      commanderName,
      commanderRank,
      commanderRgPm,
      commanderTitle,
      drafterName,
      drafterRank,
      drafterRgPm,
      drafterTitle,
      path.basename(generated.pdfPath),
      path.basename(generated.docxPath),
      JSON.stringify({ vacationsCount: vacations.length, quinqueniosCount: quinquenios.length, averbacoesCount: averbacoes.length }),
      req.user!.fullName,
      now
    );

    // Advance persistent certificate counter
    const nextCounterLast = Math.max(counterRow.lastNumber, certNumber);
    db.prepare(
      'UPDATE certificate_counters SET lastNumber = ?, unitSuffix = ?, updatedAt = ? WHERE year = ?'
    ).run(nextCounterLast, certUnitSuffix, now, certYear);

    writeAuditLog({
      userId: req.user!.id,
      userName: req.user!.fullName,
      userRole: req.user!.role,
      militarId,
      action: 'GENERATE_VACATION_LP_EXTRACT',
      entityType: 'vacation_lp_extract',
      entityId: extractId,
      details: `Gerou ${certificateCode} para ${militar.rank} ${militar.fullName} (Tempo total: ${svc.formattedTotal}).`,
    });

    const created = db.prepare('SELECT * FROM vacation_lp_extracts WHERE id = ?').get(extractId) as Record<string, unknown>;
    res.status(201).json({
      extract: {
        ...created,
        headerLines,
      },
      counter: {
        year: certYear,
        lastNumber: nextCounterLast,
        nextNumber: nextCounterLast + 1,
        unitSuffix: certUnitSuffix,
      },
    });
  });

  app.get('/api/vacations/extracts/:id/download/:format', requireAuth, (req, res) => {
    const { id, format } = req.params;
    const row = db.prepare('SELECT * FROM vacation_lp_extracts WHERE id = ?').get(id) as
      | Record<string, unknown>
      | undefined;
    if (!row) {
      res.status(404).json({ error: 'Extrato de Férias/LP não encontrado.' });
      return;
    }

    const fileName = format === 'docx' ? String(row.docxPath || '') : String(row.pdfPath || '');
    const fullPath = path.resolve(EXPORTS_DIR, fileName);
    if (!fileName || !fs.existsSync(fullPath)) {
      res.status(404).json({ error: 'Arquivo não encontrado no armazenamento local.' });
      return;
    }

    const mRow = db.prepare('SELECT fullName, rank FROM militares WHERE id = ?').get(String(row.militarId)) as
      | { fullName: string; rank: string }
      | undefined;
    const safeName = `${mRow?.rank || ''}_${mRow?.fullName || 'Militar'}_Extrato_Ferias_Licenca_Premio`
      .replace(/[^a-zA-Z0-9À-ÿ_-]/g, '_')
      .replace(/_+/g, '_');

    res.setHeader(
      'Content-Type',
      format === 'docx'
        ? 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
        : 'application/pdf'
    );
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="${safeName}.${format === 'docx' ? 'docx' : 'pdf'}"`
    );
    fs.createReadStream(fullPath).pipe(res);
  });

  // Error handler for multer / unexpected errors
  app.use((err: unknown, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
    const msg = err instanceof Error ? err.message : 'Erro interno do servidor.';
    res.status(400).json({ error: msg });
  });

  // --- VITE / STATIC FRONTEND ---
  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.resolve(distPath, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`PMMT server running on http://0.0.0.0:${PORT} (DB: ${DATA_DIR})`);
  });
}

startServer();
