import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Archive,
  ArrowLeft,
  CheckCircle2,
  Download,
  Edit3,
  Eye,
  FileCheck,
  FileText,
  FolderInput,
  History,
  Loader2,
  Plus,
  Printer,
  RefreshCw,
  Save,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { apiDownload, apiJson } from '../lib/api';
import { buildClosingText } from '../lib/closingText';
import {
  ALTERATION_CATEGORIES,
  BEHAVIOR_CLASSIFICATIONS,
  FUNCTIONAL_STATUSES,
  MONTH_NAMES_PT,
  PMMT_RANKS,
  type AlterationCategoryId,
  type AlterationRecord,
  type AuditLog,
  type AuthUser,
  type ElogioScope,
  type Folder,
  type GeneratedExtract,
  type ImportedDocument,
  type Militar,
  type ProcedureStatus,
  type SystemSettings,
  type UserRole,
} from '../types/pmmt';
import { ExtractPreview } from './ExtractPreview';

interface MilitarFichaViewProps {
  militarId: string;
  folders: Folder[];
  settings: SystemSettings;
  currentUser: AuthUser;
  userRole: UserRole;
  onBack: () => void;
  onDataChanged: () => void;
}

export function MilitarFichaView({
  militarId,
  folders,
  settings,
  currentUser,
  userRole,
  onBack,
  onDataChanged,
}: MilitarFichaViewProps) {
  const canEdit = userRole === 'administrador' || userRole === 'operador';

  const [militar, setMilitar] = useState<Militar | null>(null);
  const [records, setRecords] = useState<AlterationRecord[]>([]);
  const [documents, setDocuments] = useState<ImportedDocument[]>([]);
  const [extracts, setExtracts] = useState<GeneratedExtract[]>([]);
  const [logs, setLogs] = useState<AuditLog[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [feedback, setFeedback] = useState('');

  const [activeTab, setActiveTab] = useState<
    'registros' | 'documentos' | 'extrato' | 'cadastro' | 'historico'
  >('registros');

  // Cadastro form state
  const [editForm, setEditForm] = useState<Partial<Militar>>({});
  const [savingMilitar, setSavingMilitar] = useState(false);

  // Record modal / editor state
  const [showRecordForm, setShowRecordForm] = useState(false);
  const [editingRecord, setEditingRecord] = useState<AlterationRecord | null>(null);
  const [recCategory, setRecCategory] = useState<AlterationCategoryId>('elogio');
  const [recYear, setRecYear] = useState<number>(new Date().getFullYear());
  const [recMonth, setRecMonth] = useState<number>(1);
  const [recDate, setRecDate] = useState('');
  const [recBulletin, setRecBulletin] = useState('');
  const [recType, setRecType] = useState('');
  const [recNature, setRecNature] = useState('');
  const [recSanction, setRecSanction] = useState('');
  const [recProcStatus, setRecProcStatus] = useState<ProcedureStatus>('elogio_oficial');
  const [recElogioScope, setRecElogioScope] = useState<ElogioScope>('individual');
  const [recSource, setRecSource] = useState('');
  const [recFullText, setRecFullText] = useState('');
  const [recVerified, setRecVerified] = useState(true);
  const [savingRecord, setSavingRecord] = useState(false);

  // Category filter in Registros tab
  const [catFilter, setCatFilter] = useState<string>('todas');

  // Extract generation & confirmation state
  const [confirmedForGeneration, setConfirmedForGeneration] = useState(false);
  const [locationDate, setLocationDate] = useState(() => {
    const months = [
      'janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho',
      'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro',
    ];
    const d = new Date();
    return `${d.getDate()} de ${months[d.getMonth()]} de ${d.getFullYear()}`;
  });
  const [cmdName, setCmdName] = useState(settings.commanderName);
  const [cmdRank, setCmdRank] = useState(settings.commanderRank);
  const [cmdRgPm, setCmdRgPm] = useState(settings.commanderRgPm);
  const [cmdTitle, setCmdTitle] = useState(settings.commanderTitle);
  const [drafterName, setDrafterName] = useState(currentUser.fullName);
  const [drafterRank, setDrafterRank] = useState(currentUser.rank);
  const [drafterRgPm, setDrafterRgPm] = useState(currentUser.rgPm || '');
  const [drafterTitle, setDrafterTitle] = useState(currentUser.functionalTitle || '');
  const [generatingExtract, setGeneratingExtract] = useState(false);
  const [aiImporting, setAiImporting] = useState(false);
  const [reprocessingDocId, setReprocessingDocId] = useState<string | null>(null);
  const [pendingRgDivergeDoc, setPendingRgDivergeDoc] = useState<{
    documentId: string;
    filename: string;
    detectedRgPm?: string;
    detectedName?: string;
    recordsCount: number;
  } | null>(null);

  const loadFicha = async () => {
    setLoading(true);
    setError('');
    try {
      const data = await apiJson<{
        militar: Militar;
        records: AlterationRecord[];
        documents: ImportedDocument[];
        extracts: GeneratedExtract[];
        logs: AuditLog[];
      }>(`/api/militares/${militarId}`);
      setMilitar(data.militar);
      setEditForm(data.militar);
      setRecords(data.records);
      setDocuments(data.documents);
      setExtracts(data.extracts);
      setLogs(data.logs);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao carregar ficha do militar.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadFicha();
  }, [militarId]);

  const summary = useMemo(() => {
    const elogios = records.filter((r) => r.category === 'elogio').length;
    const punicoesAplicadas = records.filter(
      (r) => r.category === 'punicao' && r.procedureStatus === 'punicao_aplicada'
    ).length;
    const outras = records.length - elogios - punicoesAplicadas;
    const pendingReview = records.filter((r) => r.needsReview || !r.verified).length;
    const yearsNoAlt = Array.from(
      new Set(documents.flatMap((d) => d.yearsWithNoAlterations || []))
    ).sort();
    const totalDiscrepancies = documents.reduce(
      (acc, d) => acc + (d.discrepancies?.length || 0),
      0
    );
    const baseDocument = documents.find((d) => d.documentType === 'extrato_base') || null;
    return {
      elogios,
      punicoesAplicadas,
      outras,
      pendingReview,
      yearsNoAlt,
      totalDiscrepancies,
      baseDocument,
    };
  }, [records, documents]);

  useEffect(() => {
    setDrafterName(currentUser.fullName);
    setDrafterRank(currentUser.rank);
    setDrafterRgPm(currentUser.rgPm || '');
    setDrafterTitle(currentUser.functionalTitle || '');
  }, [currentUser]);

  const closingTextPreview = useMemo(() => {
    return buildClosingText(settings.closingTemplate, {
      commanderRank: cmdRank,
      commanderName: cmdName,
      commanderRgPm: cmdRgPm,
      commanderTitle: cmdTitle,
      drafterRank,
      drafterName,
      drafterRgPm,
      drafterTitle,
    });
  }, [
    settings.closingTemplate,
    cmdRank,
    cmdName,
    cmdRgPm,
    cmdTitle,
    drafterRank,
    drafterName,
    drafterRgPm,
    drafterTitle,
  ]);

  const openNewRecord = () => {
    setEditingRecord(null);
    setRecCategory('elogio');
    setRecYear(new Date().getFullYear());
    setRecMonth(1);
    setRecDate('');
    setRecBulletin('');
    setRecType('Elogio Individual');
    setRecNature('');
    setRecSanction('');
    setRecProcStatus('elogio_oficial');
    setRecElogioScope('individual');
    setRecSource('');
    setRecFullText('');
    setRecVerified(true);
    setShowRecordForm(true);
  };

  const openEditRecord = (rec: AlterationRecord) => {
    setEditingRecord(rec);
    setRecCategory(rec.category);
    setRecYear(rec.year);
    setRecMonth(rec.month);
    setRecDate(rec.publicationDate);
    setRecBulletin(rec.bulletinNumber);
    setRecType(rec.recordType);
    setRecNature(rec.nature);
    setRecSanction(rec.sanction);
    setRecProcStatus(rec.procedureStatus);
    setRecElogioScope(rec.elogioScope);
    setRecSource(rec.publicationSource);
    setRecFullText(rec.fullText);
    setRecVerified(rec.verified);
    setShowRecordForm(true);
  };

  const handleSaveRecord = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingRecord(true);
    setFeedback('');
    setError('');
    try {
      if (editingRecord) {
        await apiJson(`/api/records/${editingRecord.id}`, {
          method: 'PATCH',
          body: JSON.stringify({
            category: recCategory,
            year: recYear,
            month: recMonth,
            publicationDate: recDate,
            bulletinNumber: recBulletin,
            recordType: recType,
            nature: recNature,
            sanction: recSanction,
            procedureStatus: recProcStatus,
            elogioScope: recElogioScope,
            publicationSource: recSource,
            fullText: recFullText,
            verified: recVerified,
            needsReview: !recVerified,
          }),
        });
        setFeedback('Registro atualizado e auditado com sucesso.');
      } else {
        await apiJson('/api/records', {
          method: 'POST',
          body: JSON.stringify({
            militarId,
            category: recCategory,
            year: recYear,
            month: recMonth,
            publicationDate: recDate,
            bulletinNumber: recBulletin,
            recordType: recType,
            nature: recNature,
            sanction: recSanction,
            procedureStatus: recProcStatus,
            elogioScope: recElogioScope,
            publicationSource: recSource,
            fullText: recFullText,
          }),
        });
        setFeedback('Novo registro adicionado à ficha do militar.');
      }
      setShowRecordForm(false);
      await loadFicha();
      onDataChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao salvar registro.');
    } finally {
      setSavingRecord(false);
    }
  };

  const handleDeleteRecord = async (recId: string) => {
    setError('');
    try {
      await apiJson(`/api/records/${recId}`, { method: 'DELETE' });
      setFeedback('Registro removido da ficha.');
      await loadFicha();
      onDataChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao remover registro.');
    }
  };

  const handleSaveMilitar = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingMilitar(true);
    setError('');
    setFeedback('');
    try {
      await apiJson(`/api/militares/${militarId}`, {
        method: 'PATCH',
        body: JSON.stringify(editForm),
      });
      setFeedback('Cadastro funcional atualizado com sucesso.');
      await loadFicha();
      onDataChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao atualizar cadastro.');
    } finally {
      setSavingMilitar(false);
    }
  };

  const handleToggleArchive = async () => {
    if (!militar) return;
    try {
      await apiJson(`/api/militares/${militarId}`, {
        method: 'PATCH',
        body: JSON.stringify({ archived: !militar.archived }),
      });
      setFeedback(
        militar.archived
          ? 'Cadastro reativado.'
          : 'Cadastro arquivado. Os arquivos e registros originais foram preservados localmente.'
      );
      await loadFicha();
      onDataChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao alterar arquivamento.');
    }
  };

  const handleGenerateExtract = async () => {
    if (!confirmedForGeneration) return;
    setGeneratingExtract(true);
    setError('');
    setFeedback('');
    try {
      await apiJson('/api/extracts/generate', {
        method: 'POST',
        body: JSON.stringify({
          militarId,
          locationDate,
          commanderName: cmdName,
          commanderRank: cmdRank,
          commanderRgPm: cmdRgPm,
          commanderTitle: cmdTitle,
          drafterName,
          drafterRank,
          drafterRgPm,
          drafterTitle,
          confirmed: true,
        }),
      });
      setFeedback('Extrato de Alterações oficial gerado em PDF e DOCX.');
      setConfirmedForGeneration(false);
      await loadFicha();
      onDataChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao gerar extrato.');
    } finally {
      setGeneratingExtract(false);
    }
  };

  const handleAiImportForMilitar = async (
    e: React.ChangeEvent<HTMLInputElement>,
    docType: 'extrato_base' | 'nova_publicacao' | 'folha_alteracao' = 'folha_alteracao'
  ) => {
    const selected = Array.from(e.target.files || []);
    e.target.value = '';
    if (selected.length === 0) return;

    setAiImporting(true);
    setError('');
    setFeedback('');
    setPendingRgDivergeDoc(null);
    try {
      const formData = new FormData();
      for (const f of selected) {
        formData.append('files', f);
      }
      formData.append('militarId', militarId);
      formData.append('documentType', docType);
      formData.append('autoCreateMilitar', 'false');
      formData.append('autoFillMilitar', 'true');
      formData.append('overwriteExistingFields', 'true');

      const res = await apiJson<{
        results: Array<{
          documentId: string;
          documentType?: string;
          filename: string;
          recordsCreated: number;
          skippedDuplicates?: number;
          recordsBreakdown?: { elogios: number; punicoes: number; outras: number };
          recordsPreview?: Array<unknown>;
          updatedFields?: string[];
          detected?: { name?: string; rgPm?: string };
          rgDiverges?: boolean;
          filedInPendentes?: boolean;
          aiError?: string;
        }>;
      }>('/api/documents/import', {
        method: 'POST',
        body: formData,
      });

      const first = res.results?.[0];
      const errorsList = (res.results || []).filter((r) => r.aiError);
      const totalCreated = (res.results || []).reduce((acc, r) => acc + (r.recordsCreated || 0), 0);
      const totalSkipped = (res.results || []).reduce(
        (acc, r) => acc + (r.skippedDuplicates || 0),
        0
      );
      const totalElogios = (res.results || []).reduce(
        (acc, r) => acc + (r.recordsBreakdown?.elogios || 0),
        0
      );
      const totalPunicoes = (res.results || []).reduce(
        (acc, r) => acc + (r.recordsBreakdown?.punicoes || 0),
        0
      );
      const filledAll = Array.from(
        new Set((res.results || []).flatMap((r) => r.updatedFields || []))
      );

      if (errorsList.length > 0 && totalCreated === 0) {
        setError(
          `Não foi possível concluir a leitura automática de ${errorsList[0].filename}: ${errorsList[0].aiError}`
        );
      } else if (first?.rgDiverges) {
        setPendingRgDivergeDoc({
          documentId: first.documentId,
          filename: first.filename,
          detectedRgPm: first.detected?.rgPm,
          detectedName: first.detected?.name,
          recordsCount: first.recordsPreview?.length || 0,
        });
      } else {
        const prefix =
          docType === 'extrato_base'
            ? `Extrato antigo definido como base com ${totalCreated} registro(s)`
            : docType === 'nova_publicacao'
              ? `Base atualizada com +${totalCreated} nova(s) publicação(ões)`
              : `IA leu ${res.results.length} documento(s) e preencheu ${totalCreated} registro(s)`;
        const parts = [
          `${prefix} (${totalElogios} elogio(s), ${totalPunicoes} punição(ões)/proc.) com Data e BCG`,
        ];
        if (totalSkipped > 0) {
          parts.push(`${totalSkipped} já existente(s) na base preservado(s) sem duplicar`);
        }
        if (filledAll.length > 0) {
          parts.push(`dados atualizados: ${filledAll.join(', ')}`);
        }
        setFeedback(`${parts.join(' · ')}.`);
      }

      await loadFicha();
      onDataChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao ler Folha de Alterações com IA.');
    } finally {
      setAiImporting(false);
    }
  };

  const handleReprocessDoc = async (docId: string, forceLink = false) => {
    setReprocessingDocId(docId);
    setError('');
    setFeedback('');
    try {
      const targetDoc = documents.find((d) => d.id === docId);
      const data = await apiJson<{
        recordsCreated: number;
        skippedDuplicates?: number;
        recordsBreakdown?: { elogios: number; punicoes: number; outras: number };
        updatedFields: string[];
      }>(`/api/documents/${docId}/reprocess`, {
        method: 'POST',
        body: JSON.stringify({
          militarId,
          documentType: targetDoc?.documentType || 'folha_alteracao',
          autoCreateMilitar: false,
          autoFillMilitar: true,
          overwriteExistingFields: true,
          forceLink,
        }),
      });
      const filledMsg =
        data.updatedFields?.length > 0
          ? ` Dados atualizados: ${data.updatedFields.join(', ')}.`
          : '';
      const breakdownMsg = data.recordsBreakdown
        ? ` (${data.recordsBreakdown.elogios} elogio(s), ${data.recordsBreakdown.punicoes} punição(ões)/proc.)`
        : '';
      const dupMsg = data.skippedDuplicates
        ? ` · ${data.skippedDuplicates} já existente(s) ignorado(s)`
        : '';
      setPendingRgDivergeDoc(null);
      setFeedback(
        `IA preencheu a ficha com ${data.recordsCreated} registro(s)${breakdownMsg}${dupMsg} com Data e BCG.${filledMsg}`
      );
      await loadFicha();
      onDataChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao reprocessar documento com IA.');
    } finally {
      setReprocessingDocId(null);
    }
  };

  if (loading) {
    return (
      <div className="p-8 text-sm text-slate-500">Carregando ficha individual permanente...</div>
    );
  }

  if (!militar) {
    return (
      <div className="p-8">
        <button
          onClick={onBack}
          className="inline-flex items-center gap-2 text-sm font-medium text-[#16422F] hover:underline cursor-pointer"
        >
          <ArrowLeft className="w-4 h-4" /> Voltar
        </button>
        <p className="mt-4 text-sm text-red-600">{error || 'Militar não encontrado.'}</p>
      </div>
    );
  }

  const currentFolder = folders.find((f) => f.id === militar.folderId);
  const filteredRecords =
    catFilter === 'todas' ? records : records.filter((r) => r.category === catFilter);

  return (
    <div className="space-y-6">
      {/* Top header */}
      <div className="no-print flex flex-wrap items-center justify-between gap-4 pb-4 border-b border-slate-200">
        <div className="flex items-start gap-4">
          <button
            onClick={onBack}
            className="mt-1 p-2 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 cursor-pointer"
            title="Voltar à listagem"
          >
            <ArrowLeft className="w-4 h-4" />
          </button>
          <div>
            <p className="text-xs text-slate-500">
              Ficha Individual Permanente · RG PM{' '}
              <span className="font-mono font-semibold text-slate-800">{militar.rgPm}</span>
              {' · '}
              {militar.functionalStatus}
              {currentFolder ? ` · Pasta: ${currentFolder.name}` : ''}
              {militar.archived ? ' · Arquivado' : ''}
            </p>
            <h1 className="text-2xl font-bold text-[#0F1F18] mt-0.5">
              {militar.rank} {militar.fullName}
            </h1>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {canEdit && (
            <>
              <label
                className={`px-3.5 py-2 text-xs font-semibold rounded-lg border border-[#0F291E] bg-[#F1F5F3] hover:bg-[#E4ECE8] text-[#0F291E] inline-flex items-center gap-1.5 whitespace-nowrap ${
                  aiImporting ? 'opacity-60 pointer-events-none' : 'cursor-pointer'
                }`}
              >
                {aiImporting ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin text-[#0F291E]" />
                ) : (
                  <FileText className="w-3.5 h-3.5 text-[#0F291E]" />
                )}
                {aiImporting ? 'Lendo...' : 'Importar Extrato Antigo (Base)'}
                <input
                  type="file"
                  multiple
                  accept=".pdf,.docx,.doc,.jpg,.jpeg,.png,.webp,.txt"
                  onChange={(e) => handleAiImportForMilitar(e, 'extrato_base')}
                  disabled={aiImporting}
                  className="hidden"
                />
              </label>

              <label
                className={`px-3.5 py-2 text-xs font-semibold rounded-lg border border-amber-600/40 bg-amber-50 hover:bg-amber-100 text-[#0F1F18] inline-flex items-center gap-1.5 whitespace-nowrap ${
                  aiImporting ? 'opacity-60 pointer-events-none' : 'cursor-pointer'
                }`}
              >
                {aiImporting ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin text-[#0F291E]" />
                ) : (
                  <Sparkles className="w-3.5 h-3.5 text-[#B48A1E]" />
                )}
                {aiImporting ? 'Atualizando...' : 'Atualizar com Nova Publicação'}
                <input
                  type="file"
                  multiple
                  accept=".pdf,.docx,.doc,.jpg,.jpeg,.png,.webp,.txt"
                  onChange={(e) => handleAiImportForMilitar(e, 'nova_publicacao')}
                  disabled={aiImporting}
                  className="hidden"
                />
              </label>
            </>
          )}
          <button
            onClick={() =>
              apiDownload(
                `/api/pc-storage/militar/${militar.id}/zip`,
                `${militar.rank} - ${militar.fullName} - RG ${militar.rgPm}.zip`
              )
            }
            className="px-3.5 py-2 text-xs font-medium rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-[#0F291E] inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
          >
            <Download className="w-3.5 h-3.5 text-[#0F291E]" />
            Baixar Dossiê (ZIP)
          </button>
          {canEdit && (
            <button
              onClick={handleToggleArchive}
              className="px-3.5 py-2 text-xs font-medium rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
            >
              <Archive className="w-3.5 h-3.5" />
              {militar.archived ? 'Desarquivar' : 'Arquivar'}
            </button>
          )}
          <button
            onClick={() => setActiveTab('extrato')}
            className="px-4 py-2 text-xs font-semibold rounded-lg bg-[#0F291E] hover:bg-[#16422F] text-white inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
          >
            <FileCheck className="w-3.5 h-3.5 text-[#D4AF37]" />
            Conferir e Gerar Extrato
          </button>
        </div>
      </div>

      {error && (
        <div className="no-print p-3 rounded-lg bg-red-50 border border-red-200 text-red-800 text-sm">
          {error}
        </div>
      )}
      {feedback && (
        <div className="no-print p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-900 text-sm">
          {feedback}
        </div>
      )}
      {pendingRgDivergeDoc && (
        <div className="no-print p-3.5 rounded-lg bg-amber-50 border border-amber-300 text-amber-900 text-xs flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="font-semibold">
              RG PM diferente detectado no documento &ldquo;{pendingRgDivergeDoc.filename}&rdquo;
            </p>
            <p className="mt-0.5">
              Cadastro atual: <strong className="font-mono">{militar.rgPm}</strong> · Documento lido:{' '}
              <strong className="font-mono">{pendingRgDivergeDoc.detectedRgPm || 'não lido'}</strong>{' '}
              ({pendingRgDivergeDoc.detectedName || 'nome não lido'}). Foram encontrados{' '}
              <strong>{pendingRgDivergeDoc.recordsCount}</strong> registro(s).
            </p>
          </div>
          <button
            type="button"
            onClick={() => handleReprocessDoc(pendingRgDivergeDoc.documentId, true)}
            disabled={reprocessingDocId === pendingRgDivergeDoc.documentId}
            className="px-3.5 py-2 rounded-lg bg-amber-700 hover:bg-amber-800 text-white font-semibold cursor-pointer"
          >
            {reprocessingDocId === pendingRgDivergeDoc.documentId
              ? 'Preenchendo...'
              : 'Preencher este Militar Mesmo Assim'}
          </button>
        </div>
      )}

      {summary.baseDocument && (
        <div className="no-print px-3.5 py-2.5 rounded-lg bg-[#F1F5F3] border border-[#0F291E]/20 text-xs text-[#0F291E] flex flex-wrap items-center justify-between gap-2">
          <span className="inline-flex items-center gap-1.5">
            <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0" />
            <span>
              <strong>Base ativa carregada:</strong> {summary.baseDocument.originalFilename} (em{' '}
              {new Date(summary.baseDocument.createdAt).toLocaleDateString('pt-BR')}). Novas
              publicações enviadas serão mescladas sem duplicar registros anteriores.
            </span>
          </span>
        </div>
      )}

      {/* Dados Funcionais Resumidos do Guerreiro */}
      <div className="no-print bg-white border border-slate-200 rounded-lg p-4 grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
        <div>
          <span className="text-slate-500 block">Data de Inclusão na PMMT</span>
          <strong className="text-[#0F1F18] mt-0.5 block">
            {militar.inclusionDate || 'Não informada'}
          </strong>
        </div>
        <div>
          <span className="text-slate-500 block">BCG / BGE de Inclusão</span>
          <strong className="text-[#0F1F18] mt-0.5 block">
            {militar.inclusionBulletin || 'Não informado'}
          </strong>
        </div>
        <div>
          <span className="text-slate-500 block">Unidade (UPM)</span>
          <strong className="text-[#0F1F18] mt-0.5 block">{militar.upm || 'Não informada'}</strong>
        </div>
        <div>
          <span className="text-slate-500 block">Comportamento</span>
          <strong className="text-[#0F291E] mt-0.5 block">{militar.behavior || '—'}</strong>
        </div>
      </div>

      {/* Resumo de Conferência */}
      <div className="no-print grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
        <div className="bg-white border border-slate-200 rounded-lg p-3.5">
          <p className="text-xs text-slate-500">Elogios</p>
          <p className="text-xl font-bold text-[#0F291E] tabular-nums mt-1">{summary.elogios}</p>
        </div>
        <div className="bg-white border border-slate-200 rounded-lg p-3.5">
          <p className="text-xs text-slate-500">Punições Aplicadas</p>
          <p className="text-xl font-bold text-slate-900 tabular-nums mt-1">
            {summary.punicoesAplicadas}
          </p>
        </div>
        <div className="bg-white border border-slate-200 rounded-lg p-3.5">
          <p className="text-xs text-slate-500">Outras Alterações</p>
          <p className="text-xl font-bold text-slate-900 tabular-nums mt-1">{summary.outras}</p>
        </div>
        <div className="bg-white border border-slate-200 rounded-lg p-3.5">
          <p className="text-xs text-slate-500">Folhas Importadas</p>
          <p className="text-xl font-bold text-slate-900 tabular-nums mt-1">{documents.length}</p>
        </div>
        <div className="bg-white border border-slate-200 rounded-lg p-3.5">
          <p className="text-xs text-slate-500">Extratos Gerados</p>
          <p className="text-xl font-bold text-slate-900 tabular-nums mt-1">{extracts.length}</p>
        </div>
        <div className="bg-white border border-slate-200 rounded-lg p-3.5">
          <p className="text-xs text-slate-500">Pendências / Revisão</p>
          <p
            className={`text-xl font-bold tabular-nums mt-1 ${
              summary.pendingReview + summary.totalDiscrepancies > 0
                ? 'text-amber-600'
                : 'text-emerald-700'
            }`}
          >
            {summary.pendingReview + summary.totalDiscrepancies}
          </p>
        </div>
      </div>

      {/* Tabs */}
      <div className="no-print flex flex-wrap items-center gap-1 p-1 bg-slate-200/70 rounded-lg w-fit">
        {(
          [
            { id: 'registros', label: `Registros (${records.length})` },
            { id: 'documentos', label: `Documentos (${documents.length})` },
            { id: 'extrato', label: 'Conferência e Extrato' },
            { id: 'cadastro', label: 'Dados Funcionais' },
            { id: 'historico', label: `Histórico (${logs.length})` },
          ] as const
        ).map((tab) => (
          <button
            key={tab.id}
            onClick={() => setActiveTab(tab.id)}
            className={`px-3.5 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap cursor-pointer ${
              activeTab === tab.id
                ? 'bg-white text-[#0F291E] shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {/* TAB: REGISTROS */}
      {activeTab === 'registros' && (
        <div className="bg-white border border-slate-200 rounded-lg p-6 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <h2 className="text-base font-semibold text-[#0F1F18]">
                Registros Classificados Cronologicamente
              </h2>
              <select
                value={catFilter}
                onChange={(e) => setCatFilter(e.target.value)}
                className="text-xs border border-slate-300 rounded-lg px-2.5 py-1.5 bg-white"
              >
                <option value="todas">Todas as categorias</option>
                {ALTERATION_CATEGORIES.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.label}
                  </option>
                ))}
              </select>
            </div>
            {canEdit && (
              <button
                onClick={openNewRecord}
                className="px-3.5 py-2 text-xs font-semibold rounded-lg bg-[#0F291E] hover:bg-[#16422F] text-white inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5 text-[#D4AF37]" />
                Adicionar Registro Manual
              </button>
            )}
          </div>

          {showRecordForm && (
            <form
              onSubmit={handleSaveRecord}
              className="p-5 bg-[#F8FAF9] border border-slate-200 rounded-lg space-y-4"
            >
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-semibold text-[#0F291E]">
                  {editingRecord ? 'Corrigir Registro Extraído' : 'Novo Registro Oficial'}
                </h3>
                <button
                  type="button"
                  onClick={() => setShowRecordForm(false)}
                  className="text-xs text-slate-500 hover:text-slate-800 cursor-pointer"
                >
                  Fechar
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                <div className="sm:col-span-2">
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Categoria
                  </label>
                  <select
                    value={recCategory}
                    onChange={(e) => setRecCategory(e.target.value as AlterationCategoryId)}
                    className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white"
                  >
                    {ALTERATION_CATEGORIES.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.label}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Ano</label>
                  <input
                    type="number"
                    required
                    value={recYear}
                    onChange={(e) => setRecYear(Number(e.target.value))}
                    className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white tabular-nums"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Mês</label>
                  <select
                    value={recMonth}
                    onChange={(e) => setRecMonth(Number(e.target.value))}
                    className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white"
                  >
                    {MONTH_NAMES_PT.map((m, idx) => (
                      <option key={m} value={idx + 1}>
                        {m}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Data da Publicação
                  </label>
                  <input
                    type="text"
                    value={recDate}
                    onChange={(e) => setRecDate(e.target.value)}
                    placeholder="Ex: 14/05/2023"
                    className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Número do Boletim (BGE/BCG/BI)
                  </label>
                  <input
                    type="text"
                    value={recBulletin}
                    onChange={(e) => setRecBulletin(e.target.value)}
                    placeholder="Ex: BGE nº 102/2023"
                    className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Situação / Procedimento
                  </label>
                  <select
                    value={recProcStatus}
                    onChange={(e) => setRecProcStatus(e.target.value as ProcedureStatus)}
                    className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white"
                  >
                    <option value="elogio_oficial">Elogio Oficial</option>
                    <option value="punicao_aplicada">Punição Aplicada</option>
                    <option value="sindicancia">Sindicância (Sem Punição)</option>
                    <option value="investigacao">Investigação / Apuração</option>
                    <option value="absolvicao">Decisão Absolutória</option>
                    <option value="em_andamento">Em Andamento</option>
                    <option value="outro">Outro Registro</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Abrangência (se Elogio)
                  </label>
                  <select
                    value={recElogioScope}
                    onChange={(e) => setRecElogioScope(e.target.value as ElogioScope)}
                    className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white"
                  >
                    <option value="na">Não se aplica</option>
                    <option value="individual">Elogio Individual</option>
                    <option value="coletivo">Elogio Coletivo</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Tipo de Registro
                  </label>
                  <input
                    type="text"
                    value={recType}
                    onChange={(e) => setRecType(e.target.value)}
                    placeholder="Ex: Elogio Individual / Repreensão"
                    className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Natureza da Transgressão (se houver)
                  </label>
                  <input
                    type="text"
                    value={recNature}
                    onChange={(e) => setRecNature(e.target.value)}
                    placeholder="Ex: Leve / Média / Grave"
                    className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Sanção Aplicada (se houver)
                  </label>
                  <input
                    type="text"
                    value={recSanction}
                    onChange={(e) => setRecSanction(e.target.value)}
                    placeholder="Ex: Repreensão / Detenção"
                    className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Identificação da Publicação
                  </label>
                  <input
                    type="text"
                    value={recSource}
                    onChange={(e) => setRecSource(e.target.value)}
                    placeholder="Ex: Nota nº 45/17º BPM"
                    className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Texto Integral Original (sem resumos ou modificações)
                </label>
                <textarea
                  required
                  rows={5}
                  value={recFullText}
                  onChange={(e) => setRecFullText(e.target.value)}
                  className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white leading-relaxed"
                />
              </div>

              <div className="flex items-center justify-between">
                <label className="inline-flex items-center gap-2 text-xs text-slate-700">
                  <input
                    type="checkbox"
                    checked={recVerified}
                    onChange={(e) => setRecVerified(e.target.checked)}
                    className="rounded border-slate-300"
                  />
                  Marcar registro como conferido e validado
                </label>

                <button
                  type="submit"
                  disabled={savingRecord}
                  className="px-4 py-2 text-xs font-semibold rounded-lg bg-[#0F291E] text-white hover:bg-[#16422F] inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Save className="w-3.5 h-3.5 text-[#D4AF37]" />
                  {savingRecord ? 'Salvando...' : 'Salvar Registro'}
                </button>
              </div>
            </form>
          )}

          {filteredRecords.length === 0 ? (
            <div className="py-10 px-4 text-center border border-dashed border-slate-200 rounded-lg space-y-3">
              <p className="text-sm font-medium text-slate-700">
                Sem alterações registradas nesta visualização.
              </p>
              <p className="text-xs text-slate-500 max-w-lg mx-auto">
                Envie um Extrato Antigo (PDF) como base do militar ou uma nova Folha de Alterações
                para que a IA leia e preencha automaticamente os dados funcionais, elogios e punições
                com data e BCG.
              </p>
              {canEdit && (
                <div className="flex flex-wrap items-center justify-center gap-2.5">
                  <label className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[#0F291E] hover:bg-[#16422F] text-white text-xs font-semibold cursor-pointer">
                    <FileText className="w-3.5 h-3.5 text-[#D4AF37]" />
                    Importar Extrato Antigo como Base
                    <input
                      type="file"
                      multiple
                      accept=".pdf,.docx,.doc,.jpg,.jpeg,.png,.webp,.txt"
                      onChange={(e) => handleAiImportForMilitar(e, 'extrato_base')}
                      disabled={aiImporting}
                      className="hidden"
                    />
                  </label>
                  <label className="inline-flex items-center gap-2 px-4 py-2 rounded-lg border border-[#0F291E] bg-white hover:bg-[#F1F5F3] text-[#0F291E] text-xs font-semibold cursor-pointer">
                    <Sparkles className="w-3.5 h-3.5 text-[#B48A1E]" />
                    Ler Nova Folha com IA
                    <input
                      type="file"
                      multiple
                      accept=".pdf,.docx,.doc,.jpg,.jpeg,.png,.webp,.txt"
                      onChange={(e) => handleAiImportForMilitar(e, 'nova_publicacao')}
                      disabled={aiImporting}
                      className="hidden"
                    />
                  </label>
                </div>
              )}
            </div>
          ) : (
            <div className="divide-y divide-slate-200">
              {filteredRecords.map((rec) => {
                const catObj = ALTERATION_CATEGORIES.find((c) => c.id === rec.category);
                const dateLabel =
                  rec.publicationDate ||
                  `${MONTH_NAMES_PT[rec.month - 1]} / ${rec.year}`;
                return (
                  <div key={rec.id} className="py-4 space-y-2.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-2 text-xs">
                        <span
                          className={`font-bold px-2 py-0.5 rounded border ${
                            rec.category === 'punicao'
                              ? 'bg-red-50 text-red-800 border-red-200'
                              : rec.category === 'elogio'
                                ? 'bg-emerald-50 text-emerald-900 border-emerald-200'
                                : 'bg-slate-50 text-[#0F291E] border-slate-200'
                          }`}
                        >
                          {catObj?.label || rec.category}
                        </span>
                        <span className="px-2 py-0.5 rounded bg-slate-100 text-slate-800 font-mono tabular-nums">
                          Data: <strong>{dateLabel}</strong>
                        </span>
                        <span className="px-2 py-0.5 rounded bg-[#F8FAF9] border border-slate-200 text-slate-800">
                          BCG/BGE: <strong>{rec.bulletinNumber || rec.publicationSource || 'Não informado'}</strong>
                        </span>
                        {rec.sanction && (
                          <span className="px-2 py-0.5 rounded bg-red-50 text-red-800 font-medium">
                            Sanção: {rec.sanction}
                          </span>
                        )}
                        {rec.procedureStatus === 'sindicancia' && (
                          <span className="text-slate-600">· Sindicância</span>
                        )}
                        {rec.procedureStatus === 'investigacao' && (
                          <span className="text-slate-600">· Investigação</span>
                        )}
                        {rec.procedureStatus === 'absolvicao' && (
                          <span className="text-slate-600">· Decisão Absolutória</span>
                        )}
                        {rec.elogioScope === 'individual' && (
                          <span className="text-emerald-800 font-medium">· Individual</span>
                        )}
                        {rec.elogioScope === 'coletivo' && (
                          <span className="text-emerald-800 font-medium">· Coletivo</span>
                        )}
                      </div>

                      <div className="flex items-center gap-2">
                        <span
                          className={`text-xs font-medium inline-flex items-center gap-1 ${
                            rec.needsReview || !rec.verified
                              ? 'text-amber-700'
                              : 'text-emerald-700'
                          }`}
                        >
                          {rec.needsReview || !rec.verified ? (
                            <>
                              <AlertTriangle className="w-3.5 h-3.5" /> Pendente de conferência
                            </>
                          ) : (
                            <>
                              <CheckCircle2 className="w-3.5 h-3.5" /> Conferido
                            </>
                          )}
                        </span>
                        {canEdit && (
                          <>
                            <button
                              onClick={() => openEditRecord(rec)}
                              className="p-1.5 text-slate-500 hover:text-[#0F291E] cursor-pointer"
                              title="Editar registro"
                            >
                              <Edit3 className="w-3.5 h-3.5" />
                            </button>
                            <button
                              onClick={() => handleDeleteRecord(rec.id)}
                              className="p-1.5 text-slate-500 hover:text-red-600 cursor-pointer"
                              title="Excluir registro"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </>
                        )}
                      </div>
                    </div>

                    {rec.reviewReason && (
                      <p className="text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded px-2.5 py-1.5">
                        Motivo da revisão: {rec.reviewReason}
                      </p>
                    )}

                    <div className="space-y-1.5">
                      {String(rec.fullText || '')
                        .replace(/\r\n?/g, '\n')
                        .trim()
                        .split(/\n\s*\n+/)
                        .map((p) => p.replace(/\s+/g, ' ').trim())
                        .filter(Boolean)
                        .map((para, pIdx) => (
                          <p
                            key={pIdx}
                            className="text-xs text-slate-800 leading-relaxed text-justify"
                          >
                            {para}
                          </p>
                        ))}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* TAB: DOCUMENTOS */}
      {activeTab === 'documentos' && (
        <div className="bg-white border border-slate-200 rounded-lg p-6 space-y-4">
          <h2 className="text-base font-semibold text-[#0F1F18]">
            Folhas de Alterações Originais e Documentos Importados
          </h2>
          {documents.length === 0 ? (
            <p className="text-sm text-slate-500">
              Nenhuma Folha de Alterações importada para este militar ainda.
            </p>
          ) : (
            <div className="divide-y divide-slate-200">
              {documents.map((doc) => (
                <div key={doc.id} className="py-4 space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <p className="text-sm font-semibold text-[#0F1F18]">{doc.originalFilename}</p>
                        <span className="px-2 py-0.5 text-[10px] font-semibold rounded border border-slate-200 bg-slate-50 text-slate-700">
                          {doc.documentType === 'extrato_base'
                            ? 'Extrato Antigo (Base)'
                            : doc.documentType === 'nova_publicacao'
                              ? 'Nova Publicação'
                              : 'Folha de Alterações'}
                        </span>
                      </div>
                      <p className="text-xs text-slate-500">
                        Importado por {doc.uploadedBy} ·{' '}
                        {new Date(doc.createdAt).toLocaleString('pt-BR')} ·{' '}
                        {doc.reviewStatus === 'conferido'
                          ? 'Conferido'
                          : doc.reviewStatus === 'rejeitado'
                            ? 'Rejeitado'
                            : 'Pendente de conferência'}
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      {canEdit && (
                        <button
                          onClick={() => handleReprocessDoc(doc.id)}
                          disabled={reprocessingDocId === doc.id}
                          className="px-3 py-1.5 text-xs font-semibold border border-[#0F291E] text-[#0F291E] rounded-lg hover:bg-[#F1F5F3] inline-flex items-center gap-1.5 disabled:opacity-50 cursor-pointer"
                        >
                          <RefreshCw
                            className={`w-3.5 h-3.5 ${
                              reprocessingDocId === doc.id ? 'animate-spin' : ''
                            }`}
                          />
                          {reprocessingDocId === doc.id
                            ? 'Lendo com IA...'
                            : 'Reprocessar com IA'}
                        </button>
                      )}
                      <button
                        onClick={() =>
                          apiDownload(`/api/documents/${doc.id}/file`, doc.originalFilename)
                        }
                        className="px-3 py-1.5 text-xs font-medium border border-slate-300 rounded-lg hover:bg-slate-50 inline-flex items-center gap-1.5 cursor-pointer"
                      >
                        <Download className="w-3.5 h-3.5" /> Baixar Original
                      </button>
                    </div>
                  </div>

                  {doc.yearsWithNoAlterations?.length > 0 && (
                    <p className="text-xs text-slate-600">
                      Anos identificados sem alteração: {doc.yearsWithNoAlterations.join(', ')}
                    </p>
                  )}

                  {doc.discrepancies?.length > 0 && (
                    <div className="p-3 bg-amber-50 border border-amber-200 rounded-lg text-xs text-amber-900 space-y-1">
                      <p className="font-semibold">
                        Divergências identificadas entre Cadastro e Folha Importada:
                      </p>
                      {doc.discrepancies.map((d, i) => (
                        <p key={i}>
                          {d.label}: Cadastro ({d.cadastroValue}) vs. Documento ({d.documentValue})
                        </p>
                      ))}
                    </div>
                  )}

                  {doc.aiNotes && <p className="text-xs text-slate-600">{doc.aiNotes}</p>}
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* TAB: CONFERÊNCIA E EXTRATO */}
      {activeTab === 'extrato' && (
        <div className="space-y-6">
          <div className="no-print bg-white border border-slate-200 rounded-lg p-6 space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-base font-semibold text-[#0F1F18]">
                  Tela de Conferência e Emissão do Extrato de Alterações
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Modelo automático:{' '}
                  <strong className="text-[#0F291E]">
                    {records.length === 0
                      ? 'Simplificado (Militar Sem Alterações)'
                      : 'Completo (Com Categorias e Ordem Cronológica)'}
                  </strong>
                </p>
              </div>
              <button
                onClick={() => window.print()}
                className="px-3.5 py-2 text-xs font-medium rounded-lg border border-slate-300 bg-white hover:bg-slate-50 inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Printer className="w-3.5 h-3.5" /> Imprimir Prévia
              </button>
            </div>

            {(summary.pendingReview > 0 || summary.totalDiscrepancies > 0) && (
              <div className="p-3.5 rounded-lg bg-amber-50 border border-amber-200 text-amber-900 text-xs flex items-start gap-2.5">
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-amber-600" />
                <div>
                  <p className="font-semibold">Atenção antes da emissão definitiva:</p>
                  <p className="mt-0.5">
                    Existem {summary.pendingReview} registro(s) aguardando conferência e{' '}
                    {summary.totalDiscrepancies} divergência(s) cadastral(is). Revise-os nas abas
                    anteriores ou confirme abaixo se os dados estão aptos.
                  </p>
                </div>
              </div>
            )}

            <div className="space-y-4 text-xs">
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 p-3.5 rounded-lg bg-[#F8FAF9] border border-slate-200">
                <div className="sm:col-span-2 lg:col-span-3 flex flex-wrap items-center justify-between gap-2">
                  <span className="font-semibold text-[#0F1F18]">
                    Comandante (Assinatura do Extrato)
                  </span>
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">
                    Data do Documento ({settings.unitLocation})
                  </label>
                  <input
                    type="text"
                    value={locationDate}
                    onChange={(e) => setLocationDate(e.target.value)}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg bg-white"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">
                    Nome do Comandante
                  </label>
                  <input
                    type="text"
                    value={cmdName}
                    onChange={(e) => setCmdName(e.target.value)}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg bg-white"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">
                    Posto/Graduação do Comandante
                  </label>
                  <input
                    type="text"
                    value={cmdRank}
                    onChange={(e) => setCmdRank(e.target.value)}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg bg-white"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">
                    RG PM do Comandante
                  </label>
                  <input
                    type="text"
                    value={cmdRgPm}
                    onChange={(e) => setCmdRgPm(e.target.value)}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg bg-white"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="block font-semibold text-slate-700 mb-1">
                    Função / Cargo do Comandante
                  </label>
                  <input
                    type="text"
                    value={cmdTitle}
                    onChange={(e) => setCmdTitle(e.target.value)}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg bg-white"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 p-3.5 rounded-lg bg-slate-50 border border-slate-200">
                <div className="sm:col-span-2 lg:col-span-4 flex flex-wrap items-center justify-between gap-2">
                  <span className="font-semibold text-[#0F1F18]">
                    Responsável pela Confecção do Documento (Usuário Conectado)
                  </span>
                  <span className="text-[11px] text-slate-500">
                    Preenchido automaticamente pelo usuário autenticado (@{currentUser.username})
                  </span>
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">
                    Posto / Graduação
                  </label>
                  <input
                    type="text"
                    value={drafterRank}
                    onChange={(e) => setDrafterRank(e.target.value)}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg bg-white"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">
                    Nome do Responsável
                  </label>
                  <input
                    type="text"
                    value={drafterName}
                    onChange={(e) => setDrafterName(e.target.value)}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg bg-white"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">
                    RG PM (opcional)
                  </label>
                  <input
                    type="text"
                    value={drafterRgPm}
                    onChange={(e) => setDrafterRgPm(e.target.value)}
                    placeholder="Ex: 885.898"
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg bg-white"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">
                    Função / Setor (opcional)
                  </label>
                  <input
                    type="text"
                    value={drafterTitle}
                    onChange={(e) => setDrafterTitle(e.target.value)}
                    placeholder="Auxiliar da Divisão Administrativa"
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg bg-white"
                  />
                </div>
              </div>
            </div>

            {canEdit && (
              <div className="pt-3 border-t border-slate-200 flex flex-wrap items-center justify-between gap-4">
                <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-800 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={confirmedForGeneration}
                    onChange={(e) => setConfirmedForGeneration(e.target.checked)}
                    className="rounded border-slate-300"
                  />
                  Confirmo que conferi os dados funcionais, elogios, punições e anos sem alterações antes da emissão definitiva.
                </label>

                <button
                  onClick={handleGenerateExtract}
                  disabled={!confirmedForGeneration || generatingExtract}
                  className="px-4 py-2.5 text-xs font-semibold rounded-lg bg-[#0F291E] hover:bg-[#16422F] text-white disabled:opacity-50 inline-flex items-center gap-2 cursor-pointer"
                >
                  <FileCheck className="w-4 h-4 text-[#D4AF37]" />
                  {generatingExtract
                    ? 'Gerando PDF e DOCX...'
                    : 'Gerar Extrato Oficial (PDF e DOCX)'}
                </button>
              </div>
            )}

            {extracts.length > 0 && (
              <div className="pt-4 border-t border-slate-200 space-y-2">
                <h3 className="text-xs font-semibold text-slate-700">
                  Extratos Emitidos para este Militar
                </h3>
                <div className="divide-y divide-slate-100">
                  {extracts.map((ext) => (
                    <div
                      key={ext.id}
                      className="py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs"
                    >
                      <div>
                        <span className="font-semibold text-[#0F1F18]">
                          v{ext.version || 1} ·{' '}
                          {ext.mode === 'sem_alteracoes'
                            ? 'Modelo Simplificado (Sem Alterações)'
                            : 'Modelo Completo (Com Alterações)'}
                        </span>
                        {' · '}
                        <span className="text-slate-500">
                          {new Date(ext.createdAt).toLocaleString('pt-BR')} · por {ext.generatedBy}
                        </span>
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          onClick={() =>
                            apiDownload(
                              `/api/extracts/${ext.id}/download/pdf`,
                              `Extrato_${militar.rgPm}_v${ext.version || 1}.pdf`
                            )
                          }
                          className="px-2.5 py-1 rounded border border-slate-300 hover:bg-slate-50 font-medium inline-flex items-center gap-1 cursor-pointer"
                        >
                          <Download className="w-3 h-3" /> PDF
                        </button>
                        <button
                          onClick={() =>
                            apiDownload(
                              `/api/extracts/${ext.id}/download/docx`,
                              `Extrato_${militar.rgPm}_v${ext.version || 1}.docx`
                            )
                          }
                          className="px-2.5 py-1 rounded border border-slate-300 hover:bg-slate-50 font-medium inline-flex items-center gap-1 cursor-pointer"
                        >
                          <Download className="w-3 h-3" /> DOCX
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>

          <div className="no-print flex items-center gap-2 text-xs text-slate-500">
            <Eye className="w-4 h-4" />
            <span>Visualização prévia fiel do documento oficial:</span>
          </div>

          <ExtractPreview
            militar={militar}
            records={records}
            settings={settings}
            locationDate={locationDate}
            commanderName={cmdName}
            commanderRank={cmdRank}
            commanderRgPm={cmdRgPm}
            commanderTitle={cmdTitle}
            drafterName={drafterName}
            drafterRank={drafterRank}
            closingText={closingTextPreview}
          />
        </div>
      )}

      {/* TAB: DADOS FUNCIONAIS */}
      {activeTab === 'cadastro' && (
        <form
          onSubmit={handleSaveMilitar}
          className="bg-white border border-slate-200 rounded-lg p-6 space-y-4"
        >
          <h2 className="text-base font-semibold text-[#0F1F18]">
            Cadastro Individual Permanente
          </h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 text-xs">
            <div className="sm:col-span-2">
              <label className="block font-semibold text-slate-700 mb-1">Nome Completo</label>
              <input
                type="text"
                disabled={!canEdit}
                value={editForm.fullName || ''}
                onChange={(e) => setEditForm({ ...editForm, fullName: e.target.value })}
                className="w-full px-3 py-2 border border-slate-300 rounded-lg disabled:bg-slate-50"
              />
            </div>

            <div>
              <label className="block font-semibold text-slate-700 mb-1">RG PM (Chave Única)</label>
              <input
                type="text"
                disabled={!canEdit}
                value={editForm.rgPm || ''}
                onChange={(e) => setEditForm({ ...editForm, rgPm: e.target.value })}
                className="w-full px-3 py-2 border border-slate-300 rounded-lg font-mono disabled:bg-slate-50"
              />
            </div>

            <div>
              <label className="block font-semibold text-slate-700 mb-1">Posto / Graduação</label>
              <select
                disabled={!canEdit}
                value={editForm.rank || ''}
                onChange={(e) => setEditForm({ ...editForm, rank: e.target.value })}
                className="w-full px-3 py-2 border border-slate-300 rounded-lg bg-white disabled:bg-slate-50"
              >
                {PMMT_RANKS.map((r) => (
                  <option key={r} value={r}>
                    {r}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block font-semibold text-slate-700 mb-1">
                Data de Inclusão na PMMT
              </label>
              <input
                type="text"
                disabled={!canEdit}
                value={editForm.inclusionDate || ''}
                onChange={(e) => setEditForm({ ...editForm, inclusionDate: e.target.value })}
                className="w-full px-3 py-2 border border-slate-300 rounded-lg disabled:bg-slate-50"
              />
            </div>

            <div>
              <label className="block font-semibold text-slate-700 mb-1">
                Número do BGE/BCG de Inclusão
              </label>
              <input
                type="text"
                disabled={!canEdit}
                value={editForm.inclusionBulletin || ''}
                onChange={(e) =>
                  setEditForm({ ...editForm, inclusionBulletin: e.target.value })
                }
                className="w-full px-3 py-2 border border-slate-300 rounded-lg disabled:bg-slate-50"
              />
            </div>

            <div>
              <label className="block font-semibold text-slate-700 mb-1">
                Unidade Policial Militar (UPM)
              </label>
              <input
                type="text"
                disabled={!canEdit}
                value={editForm.upm || ''}
                onChange={(e) => setEditForm({ ...editForm, upm: e.target.value })}
                className="w-full px-3 py-2 border border-slate-300 rounded-lg disabled:bg-slate-50"
              />
            </div>

            <div>
              <label className="block font-semibold text-slate-700 mb-1">
                Classificação de Comportamento
              </label>
              <select
                disabled={!canEdit}
                value={editForm.behavior || 'Bom'}
                onChange={(e) => setEditForm({ ...editForm, behavior: e.target.value })}
                className="w-full px-3 py-2 border border-slate-300 rounded-lg bg-white disabled:bg-slate-50"
              >
                {BEHAVIOR_CLASSIFICATIONS.map((b) => (
                  <option key={b} value={b}>
                    {b}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block font-semibold text-slate-700 mb-1">Situação Funcional</label>
              <select
                disabled={!canEdit}
                value={editForm.functionalStatus || 'Ativo'}
                onChange={(e) => setEditForm({ ...editForm, functionalStatus: e.target.value })}
                className="w-full px-3 py-2 border border-slate-300 rounded-lg bg-white disabled:bg-slate-50"
              >
                {FUNCTIONAL_STATUSES.map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block font-semibold text-slate-700 mb-1">
                <span className="inline-flex items-center gap-1">
                  <FolderInput className="w-3.5 h-3.5" /> Pasta Vinculada
                </span>
              </label>
              <select
                disabled={!canEdit}
                value={editForm.folderId || ''}
                onChange={(e) =>
                  setEditForm({ ...editForm, folderId: e.target.value || null })
                }
                className="w-full px-3 py-2 border border-slate-300 rounded-lg bg-white disabled:bg-slate-50"
              >
                <option value="">Sem pasta específica</option>
                {folders
                  .filter((f) => !f.archived)
                  .map((f) => (
                    <option key={f.id} value={f.id}>
                      {f.name}
                    </option>
                  ))}
              </select>
            </div>

            <div className="sm:col-span-2 lg:col-span-3">
              <label className="block font-semibold text-slate-700 mb-1">
                Observações Administrativas
              </label>
              <textarea
                rows={3}
                disabled={!canEdit}
                value={editForm.notes || ''}
                onChange={(e) => setEditForm({ ...editForm, notes: e.target.value })}
                className="w-full px-3 py-2 border border-slate-300 rounded-lg disabled:bg-slate-50"
              />
            </div>
          </div>

          {canEdit && (
            <div className="flex justify-end">
              <button
                type="submit"
                disabled={savingMilitar}
                className="px-4 py-2 text-xs font-semibold rounded-lg bg-[#0F291E] hover:bg-[#16422F] text-white inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Save className="w-3.5 h-3.5 text-[#D4AF37]" />
                {savingMilitar ? 'Salvando...' : 'Salvar Alterações Cadastrais'}
              </button>
            </div>
          )}
        </form>
      )}

      {/* TAB: HISTÓRICO */}
      {activeTab === 'historico' && (
        <div className="bg-white border border-slate-200 rounded-lg p-6 space-y-4">
          <h2 className="text-base font-semibold text-[#0F1F18] flex items-center gap-2">
            <History className="w-4 h-4 text-[#0F291E]" />
            Histórico Individual de Atualizações e Conferências
          </h2>
          {logs.length === 0 ? (
            <p className="text-sm text-slate-500">Nenhuma movimentação registrada.</p>
          ) : (
            <div className="divide-y divide-slate-200">
              {logs.map((l) => (
                <div key={l.id} className="py-3 text-xs flex flex-wrap justify-between gap-2">
                  <div>
                    <span className="font-semibold text-[#0F1F18]">{l.details}</span>
                    <p className="text-slate-500 mt-0.5">
                      {l.userName} ({l.userRole}) · Ação: {l.action}
                    </p>
                  </div>
                  <span className="text-slate-400 font-mono tabular-nums">
                    {new Date(l.createdAt).toLocaleString('pt-BR')}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
