import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Award,
  Calendar,
  CheckCircle2,
  Clock,
  Download,
  Edit3,
  Eye,
  FileCheck,
  FileText,
  FileUp,
  Loader2,
  Plus,
  Save,
  Sparkles,
  Trash2,
  UploadCloud,
} from 'lucide-react';
import { apiDownload, apiJson } from '../lib/api';
import {
  calculatePendingLicensePremium,
  calculatePendingVacations,
  calculateServiceTime,
  formatDateDDMMYYYY,
  formatDatePtBrLong,
  formatQuinquenioEnjoymentLine,
} from '../lib/serviceTime';
import {
  DEFAULT_CERTIFICATE_UNIT_SUFFIX,
  DEFAULT_TERCO_CONSTITUCIONAL_NOTE,
  PMMT_RANKS,
  type AuthUser,
  type AverbacaoRecord,
  type LicensePremiumEnjoyment,
  type LicensePremiumQuinquenio,
  type Militar,
  type SystemSettings,
  type UserRole,
  type VacationLpExtract,
  type VacationRecord,
} from '../types/pmmt';
import { VacationLpPreview } from './VacationLpPreview';

interface VacationLpViewProps {
  militares: Militar[];
  settings: SystemSettings;
  currentUser: AuthUser;
  userRole: UserRole;
  onDataChanged: () => void;
}

type VacationDocScope =
  | 'lp_ferias_base'
  | 'folha_ferias'
  | 'folha_licenca_premio'
  | 'folha_averbacao'
  | 'folha_ferias_lp_auto';

interface VacationImportResult {
  documentId: string;
  filename: string;
  militarId: string | null;
  militarName?: string | null;
  militarRank?: string | null;
  militarRgPm?: string | null;
  militarMatricula?: string;
  militarAutoCreated?: boolean;
  updatedFields?: string[];
  vacationsAdded?: number;
  vacationsUpdated?: number;
  vacationsSkipped?: number;
  quinqueniosAdded?: number;
  quinqueniosUpdated?: number;
  averbacoesAdded?: number;
  aiNotes?: string;
  aiError?: string;
}

export function VacationLpView({
  militares,
  settings,
  currentUser,
  userRole,
  onDataChanged,
}: VacationLpViewProps) {
  const canEdit = userRole === 'administrador' || userRole === 'operador';

  const activeMilitares = useMemo(
    () => militares.filter((m) => !m.archived),
    [militares]
  );

  const [selectedMilitarId, setSelectedMilitarId] = useState<string>(
    () => activeMilitares[0]?.id || ''
  );

  useEffect(() => {
    if (!selectedMilitarId && activeMilitares.length > 0) {
      setSelectedMilitarId(activeMilitares[0].id);
    }
  }, [activeMilitares, selectedMilitarId]);

  const [militar, setMilitar] = useState<Militar | null>(null);
  const [vacations, setVacations] = useState<VacationRecord[]>([]);
  const [quinquenios, setQuinquenios] = useState<LicensePremiumQuinquenio[]>([]);
  const [averbacoes, setAverbacoes] = useState<AverbacaoRecord[]>([]);
  const [extracts, setExtracts] = useState<VacationLpExtract[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [feedback, setFeedback] = useState('');

  const [subTab, setSubTab] = useState<
    'importar' | 'ferias' | 'licenca' | 'averbacoes' | 'emitir'
  >('importar');

  // Inline Militar identity quick fields (Matrícula & Inclusão)
  const [editMatricula, setEditMatricula] = useState('');
  const [editInclusionDate, setEditInclusionDate] = useState('');
  const [editRank, setEditRank] = useState('');
  const [savingIdentity, setSavingIdentity] = useState(false);

  // Import state
  const [docScope, setDocScope] = useState<VacationDocScope>('folha_ferias_lp_auto');
  const [importFiles, setImportFiles] = useState<File[]>([]);
  const [importing, setImporting] = useState(false);
  const [importResults, setImportResults] = useState<VacationImportResult[] | null>(null);

  // New/Edit Férias state
  const [editingVacId, setEditingVacId] = useState<string | null>(null);
  const [vacForm, setVacForm] = useState({
    periodStart: '',
    periodEnd: '',
    situation: 'GOZADA',
    bulletinNumber: '',
    startDate: '',
    daysTotal: 30,
    daysEnjoyed: 30,
  });

  // New/Edit Quinquênio state
  const [editingQuinqId, setEditingQuinqId] = useState<string | null>(null);
  const [quinqForm, setQuinqForm] = useState<{
    periodStart: string;
    periodEnd: string;
    concessionBulletin: string;
    grantedDays: number;
    enjoyments: LicensePremiumEnjoyment[];
  }>({
    periodStart: '',
    periodEnd: '',
    concessionBulletin: '',
    grantedDays: 90,
    enjoyments: [],
  });
  const [newEnjoymentDraft, setNewEnjoymentDraft] = useState({
    days: 30,
    bulletin: '',
    startDate: '',
  });

  // New/Edit Averbação & Terço state
  const [tercoNote, setTercoNote] = useState(DEFAULT_TERCO_CONSTITUCIONAL_NOTE);
  const [savingTerco, setSavingTerco] = useState(false);
  const [avForm, setAvForm] = useState({
    description: '',
    origin: '',
    years: 0,
    months: 0,
    days: 0,
    bulletinNumber: '',
  });

  // Extract generation form state
  const [headerLinesText, setHeaderLinesText] = useState(() =>
    [
      settings.institutionHeaderLine2 || '6° COMANDO REGIONAL',
      settings.institutionHeaderLine3 || '17°BPM MIRASSOL D’OESTE',
      '2º PELOTÃO DE RIO BRANCO',
      'NPM DE SALTO DO CÉU',
    ]
      .filter(Boolean)
      .join('\n')
  );
  const [divisionLabel, setDivisionLabel] = useState(
    settings.institutionHeaderLine4 || 'DIVISÃO ADMINISTRATIVA'
  );
  const [referenceDate, setReferenceDate] = useState(() => formatDateDDMMYYYY(new Date()));
  const [locationDate, setLocationDate] = useState(() => formatDatePtBrLong(new Date()));
  const [unitLocation, setUnitLocation] = useState(settings.unitLocation || 'Quartel em Salto do Céu - MT');

  const [drafterName, setDrafterName] = useState(currentUser.fullName);
  const [drafterRank, setDrafterRank] = useState(currentUser.rank);
  const [drafterRgPm, setDrafterRgPm] = useState(currentUser.rgPm || '');
  const [drafterTitle, setDrafterTitle] = useState(
    currentUser.functionalTitle || 'Auxiliar Administrativo – NPM de Salto do Céu'
  );
  const [drafterUnitTag, setDrafterUnitTag] = useState('NPMSDC/17°BPM/PMMT');

  const [cmdName, setCmdName] = useState(settings.commanderName);
  const [cmdRank, setCmdRank] = useState(settings.commanderRank);
  const [cmdRgPm, setCmdRgPm] = useState(settings.commanderRgPm);
  const [cmdTitle, setCmdTitle] = useState(settings.commanderTitle);

  const [showPreview, setShowPreview] = useState(true);
  const [generating, setGenerating] = useState(false);

  // Certidão counter state
  const [certYear, setCertYear] = useState(() => new Date().getFullYear());
  const [certNumber, setCertNumber] = useState(1);
  const [certLastNumber, setCertLastNumber] = useState(0);
  const [certUnitSuffix, setCertUnitSuffix] = useState(DEFAULT_CERTIFICATE_UNIT_SUFFIX);
  const [savingCounter, setSavingCounter] = useState(false);

  const loadCertCounter = useCallback(async (yearToLoad: number) => {
    try {
      const res = await apiJson<{
        year: number;
        lastNumber: number;
        nextNumber: number;
        unitSuffix: string;
      }>(`/api/vacations/certificate-counter?year=${yearToLoad}`);
      setCertLastNumber(res.lastNumber);
      setCertNumber(res.nextNumber);
      setCertUnitSuffix(res.unitSuffix || DEFAULT_CERTIFICATE_UNIT_SUFFIX);
    } catch {
      // non-blocking
    }
  }, []);

  useEffect(() => {
    loadCertCounter(certYear);
  }, [certYear, loadCertCounter]);

  const loadMilitarVacations = useCallback(async (id: string) => {
    if (!id) {
      setMilitar(null);
      setVacations([]);
      setQuinquenios([]);
      setAverbacoes([]);
      setExtracts([]);
      return;
    }
    setLoading(true);
    setError('');
    try {
      const data = await apiJson<{
        militar: Militar;
        vacations: VacationRecord[];
        quinquenios: LicensePremiumQuinquenio[];
        averbacoes: AverbacaoRecord[];
        extracts: VacationLpExtract[];
      }>(`/api/vacations/${id}`);
      setMilitar(data.militar);
      setVacations(data.vacations);
      setQuinquenios(data.quinquenios);
      setAverbacoes(data.averbacoes);
      setExtracts(data.extracts);

      setEditMatricula(data.militar.matricula || '');
      setEditInclusionDate(data.militar.inclusionDate || '');
      setEditRank(data.militar.rank || 'Sd PM');
      setTercoNote(
        data.militar.tercoConstitucionalNote?.trim() || DEFAULT_TERCO_CONSTITUCIONAL_NOTE
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao carregar dados de Férias e LP.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadMilitarVacations(selectedMilitarId);
  }, [selectedMilitarId, loadMilitarVacations]);

  const serviceTime = useMemo(
    () =>
      calculateServiceTime(
        editInclusionDate || militar?.inclusionDate || '',
        referenceDate,
        averbacoes
      ),
    [editInclusionDate, militar?.inclusionDate, referenceDate, averbacoes]
  );

  const vacSummary = useMemo(() => calculatePendingVacations(vacations), [vacations]);
  const lpSummary = useMemo(() => calculatePendingLicensePremium(quinquenios), [quinquenios]);

  const handleSaveIdentity = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!militar) return;
    setSavingIdentity(true);
    setError('');
    setFeedback('');
    try {
      await apiJson(`/api/militares/${militar.id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          matricula: editMatricula,
          inclusionDate: editInclusionDate,
          rank: editRank,
        }),
      });
      await loadMilitarVacations(militar.id);
      onDataChanged();
      setFeedback('Matrícula, posto e data de inclusão atualizados.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao atualizar dados.');
    } finally {
      setSavingIdentity(false);
    }
  };

  const handleImportDocuments = async (e: React.FormEvent) => {
    e.preventDefault();
    if (importFiles.length === 0) return;
    setImporting(true);
    setError('');
    setFeedback('');
    setImportResults(null);

    try {
      const formData = new FormData();
      for (const f of importFiles) {
        formData.append('files', f);
      }
      if (selectedMilitarId) {
        formData.append('militarId', selectedMilitarId);
      }
      formData.append('documentScope', docScope);
      formData.append('autoCreateMilitar', 'true');

      const data = await apiJson<{ results: VacationImportResult[] }>('/api/vacations/import', {
        method: 'POST',
        body: formData,
      });

      setImportResults(data.results);
      setImportFiles([]);
      onDataChanged();

      const firstLinked = data.results.find((r) => r.militarId);
      if (firstLinked?.militarId) {
        setSelectedMilitarId(firstLinked.militarId);
        await loadMilitarVacations(firstLinked.militarId);
      } else if (selectedMilitarId) {
        await loadMilitarVacations(selectedMilitarId);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro durante a leitura pela IA.');
    } finally {
      setImporting(false);
    }
  };

  // --- Férias CRUD ---
  const handleSaveVacation = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!militar) return;
    setError('');
    try {
      if (editingVacId) {
        await apiJson(`/api/vacations/ferias/${editingVacId}`, {
          method: 'PATCH',
          body: JSON.stringify(vacForm),
        });
      } else {
        await apiJson('/api/vacations/ferias', {
          method: 'POST',
          body: JSON.stringify({ militarId: militar.id, ...vacForm }),
        });
      }
      setEditingVacId(null);
      setVacForm({
        periodStart: '',
        periodEnd: '',
        situation: 'GOZADA',
        bulletinNumber: '',
        startDate: '',
        daysTotal: 30,
        daysEnjoyed: 30,
      });
      await loadMilitarVacations(militar.id);
      setFeedback('Período de férias salvo.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao salvar férias.');
    }
  };

  const handleDeleteVacation = async (id: string) => {
    if (!militar) return;
    await apiJson(`/api/vacations/ferias/${id}`, { method: 'DELETE' });
    await loadMilitarVacations(militar.id);
  };

  // --- Quinquênio CRUD ---
  const handleSaveQuinquenio = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!militar) return;
    setError('');
    try {
      if (editingQuinqId) {
        await apiJson(`/api/vacations/quinquenios/${editingQuinqId}`, {
          method: 'PATCH',
          body: JSON.stringify(quinqForm),
        });
      } else {
        await apiJson('/api/vacations/quinquenios', {
          method: 'POST',
          body: JSON.stringify({ militarId: militar.id, ...quinqForm }),
        });
      }
      setEditingQuinqId(null);
      setQuinqForm({
        periodStart: '',
        periodEnd: '',
        concessionBulletin: '',
        grantedDays: 90,
        enjoyments: [],
      });
      await loadMilitarVacations(militar.id);
      setFeedback('Qüinqüênio de Licença Prêmio salvo.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao salvar qüinqüênio.');
    }
  };

  const handleAddEnjoymentToForm = () => {
    if (!newEnjoymentDraft.days && !newEnjoymentDraft.bulletin) return;
    setQuinqForm((prev) => ({
      ...prev,
      enjoyments: [
        ...prev.enjoyments,
        {
          days: Number(newEnjoymentDraft.days) || 30,
          bulletin: newEnjoymentDraft.bulletin.trim(),
          startDate: newEnjoymentDraft.startDate.trim(),
        },
      ],
    }));
    setNewEnjoymentDraft({ days: 30, bulletin: '', startDate: '' });
  };

  const handleDeleteQuinquenio = async (id: string) => {
    if (!militar) return;
    await apiJson(`/api/vacations/quinquenios/${id}`, { method: 'DELETE' });
    await loadMilitarVacations(militar.id);
  };

  // --- Terço & Averbações ---
  const handleSaveTercoNote = async () => {
    if (!militar) return;
    setSavingTerco(true);
    try {
      await apiJson(`/api/militares/${militar.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ tercoConstitucionalNote: tercoNote }),
      });
      await loadMilitarVacations(militar.id);
      setFeedback('Observação do Terço Constitucional salva.');
    } finally {
      setSavingTerco(false);
    }
  };

  const handleAddAverbacao = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!militar) return;
    try {
      await apiJson('/api/vacations/averbacoes', {
        method: 'POST',
        body: JSON.stringify({ militarId: militar.id, ...avForm }),
      });
      setAvForm({
        description: '',
        origin: '',
        years: 0,
        months: 0,
        days: 0,
        bulletinNumber: '',
      });
      await loadMilitarVacations(militar.id);
      setFeedback('Tempo averbado adicionado e somado ao tempo de serviço.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao adicionar averbação.');
    }
  };

  const handleDeleteAverbacao = async (id: string) => {
    if (!militar) return;
    await apiJson(`/api/vacations/averbacoes/${id}`, { method: 'DELETE' });
    await loadMilitarVacations(militar.id);
  };

  const cleanCertSuffix =
    certUnitSuffix.trim().replace(/^\/+|\/+$/g, '') || DEFAULT_CERTIFICATE_UNIT_SUFFIX;
  const safeCertNum = Math.max(1, Math.floor(Number(certNumber) || 1));
  const certificateCode = `CERTIDÃO nº  ${String(safeCertNum).padStart(2, '0')}/${cleanCertSuffix}/${certYear}`;

  const handleSaveCounter = async () => {
    setSavingCounter(true);
    setError('');
    setFeedback('');
    try {
      const targetLast = Math.max(0, safeCertNum - 1);
      const res = await apiJson<{
        year: number;
        lastNumber: number;
        nextNumber: number;
        unitSuffix: string;
      }>('/api/vacations/certificate-counter', {
        method: 'PATCH',
        body: JSON.stringify({
          year: certYear,
          lastNumber: targetLast,
          unitSuffix: cleanCertSuffix,
        }),
      });
      setCertLastNumber(res.lastNumber);
      setCertNumber(res.nextNumber);
      setCertUnitSuffix(res.unitSuffix);
      setFeedback(
        `Contador de certidão atualizado: próxima será nº ${String(res.nextNumber).padStart(2, '0')}/${res.year}.`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao atualizar contador de certidão.');
    } finally {
      setSavingCounter(false);
    }
  };

  // --- Generate Official Extrato ---
  const handleGenerateExtract = async () => {
    if (!militar) return;
    setGenerating(true);
    setError('');
    setFeedback('');
    try {
      const headerLines = headerLinesText
        .split('\n')
        .map((l) => l.trim())
        .filter(Boolean);

      const res = await apiJson<{
        extract: VacationLpExtract;
        counter?: {
          year: number;
          lastNumber: number;
          nextNumber: number;
          unitSuffix: string;
        };
      }>('/api/vacations/extracts/generate', {
        method: 'POST',
        body: JSON.stringify({
          militarId: militar.id,
          headerLines,
          divisionLabel,
          certificateNumber: safeCertNum,
          certificateYear: certYear,
          certificateUnitSuffix: cleanCertSuffix,
          referenceDate,
          unitLocation,
          locationDate,
          tercoNote,
          commanderName: cmdName,
          commanderRank: cmdRank,
          commanderRgPm: cmdRgPm,
          commanderTitle: cmdTitle,
          drafterName,
          drafterRank,
          drafterRgPm,
          drafterTitle,
          drafterUnitTag,
        }),
      });
      if (res.counter) {
        setCertLastNumber(res.counter.lastNumber);
        setCertNumber(res.counter.nextNumber);
        setCertUnitSuffix(res.counter.unitSuffix);
      }
      await loadMilitarVacations(militar.id);
      setFeedback(
        `${res.extract.certificateCode || 'Extrato'} gerado em PDF e DOCX com sucesso.`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao gerar extrato.');
    } finally {
      setGenerating(false);
    }
  };

  const headerLinesArray = useMemo(
    () =>
      headerLinesText
        .split('\n')
        .map((l) => l.trim())
        .filter(Boolean),
    [headerLinesText]
  );

  return (
    <div className="space-y-6">
      {/* Page Header */}
      <div className="pb-4 border-b border-slate-200 flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-[#0F1F18]">
            Extrato de Férias e Licença Prêmio
          </h1>
          <p className="text-sm text-slate-600 mt-1">
            Leitura resumida de folhas de férias, licença prêmio, averbações e extratos antigos com contagem automática do tempo de serviço.
          </p>
        </div>

        <div className="min-w-[280px] sm:min-w-[340px]">
          <label className="block text-[11px] font-semibold text-slate-600 mb-1">
            Militar Selecionado
          </label>
          <select
            value={selectedMilitarId}
            onChange={(e) => setSelectedMilitarId(e.target.value)}
            className="w-full px-3 py-2 border border-slate-300 rounded-lg bg-white text-xs font-medium text-[#0F1F18]"
          >
            <option value="">Detectar / Cadastrar automaticamente via folha (IA)</option>
            {activeMilitares.map((m) => (
              <option key={m.id} value={m.id}>
                {m.rank} {m.fullName} — RG {m.rgPm}
                {m.matricula ? ` · Mat. ${m.matricula}` : ''}
              </option>
            ))}
          </select>
        </div>
      </div>

      {error && (
        <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-red-800 text-xs">
          {error}
        </div>
      )}
      {feedback && (
        <div className="p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-900 text-xs flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{feedback}</span>
        </div>
      )}

      {/* Selected Militar Functional Strip + Live Service Time Summary */}
      {militar && (
        <div className="space-y-4">
          <form
            onSubmit={handleSaveIdentity}
            className="bg-white border border-slate-200 rounded-lg p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 items-end text-xs"
          >
            <div>
              <p className="text-[11px] text-slate-500">Policial Militar</p>
              <p className="font-bold text-[#0F1F18] text-sm truncate">
                {militar.fullName}
              </p>
              <p className="text-[11px] font-mono text-slate-600">RG PM {militar.rgPm}</p>
            </div>

            <div>
              <label className="block font-semibold text-slate-700 mb-1">Posto / Grad.</label>
              <select
                value={editRank}
                onChange={(e) => setEditRank(e.target.value)}
                disabled={!canEdit}
                className="w-full px-2.5 py-1.5 border border-slate-300 rounded bg-white"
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
                Matrícula Funcional
              </label>
              <input
                type="text"
                value={editMatricula}
                onChange={(e) => setEditMatricula(e.target.value)}
                disabled={!canEdit}
                placeholder="Ex: 258936"
                className="w-full px-2.5 py-1.5 border border-slate-300 rounded font-mono"
              />
            </div>

            <div>
              <label className="block font-semibold text-slate-700 mb-1">
                Data de Inclusão na PMMT
              </label>
              <input
                type="text"
                value={editInclusionDate}
                onChange={(e) => setEditInclusionDate(e.target.value)}
                disabled={!canEdit}
                placeholder="DD/MM/AAAA"
                className="w-full px-2.5 py-1.5 border border-slate-300 rounded font-mono"
              />
            </div>

            {canEdit && (
              <div>
                <button
                  type="submit"
                  disabled={savingIdentity}
                  className="w-full px-3 py-1.5 rounded bg-[#0F291E] hover:bg-[#16422F] text-white font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <Save className="w-3.5 h-3.5" />
                  {savingIdentity ? 'Salvando...' : 'Atualizar Dados'}
                </button>
              </div>
            )}
          </form>

          {/* Service Time & Balances KPIs */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <div className="bg-white border border-slate-200 rounded-lg p-3.5">
              <p className="text-[11px] text-slate-500 flex items-center gap-1">
                <Clock className="w-3.5 h-3.5 text-[#0F291E]" />
                Tempo Efetivo PMMT (até {referenceDate})
              </p>
              <p className="text-lg font-bold text-[#0F1F18] font-mono tabular-nums mt-1">
                {serviceTime.formattedEffective}
              </p>
            </div>

            <div className="bg-white border border-slate-200 rounded-lg p-3.5">
              <p className="text-[11px] text-slate-500 flex items-center gap-1">
                <Award className="w-3.5 h-3.5 text-amber-700" />
                Tempo Averbado ({averbacoes.length})
              </p>
              <p className="text-lg font-bold text-amber-800 font-mono tabular-nums mt-1">
                + {serviceTime.formattedAverbado}
              </p>
            </div>

            <div className="bg-[#F1F5F3] border border-[#0F291E]/30 rounded-lg p-3.5">
              <p className="text-[11px] font-semibold text-[#0F291E]">
                Tempo Total Somado (Certidão)
              </p>
              <p className="text-lg font-bold text-[#0F291E] font-mono tabular-nums mt-1">
                {serviceTime.formattedTotal}
              </p>
            </div>

            <div className="bg-white border border-slate-200 rounded-lg p-3.5">
              <p className="text-[11px] text-slate-500 flex items-center gap-1">
                <Calendar className="w-3.5 h-3.5 text-emerald-700" />
                Pendências Apuradas
              </p>
              <p className="text-xs font-semibold text-[#0F1F18] mt-1">
                Férias: {vacSummary.pendingCount} período(s) ({vacSummary.pendingDays}d)
              </p>
              <p className="text-xs font-semibold text-slate-700">
                Lic. Prêmio: {lpSummary.pendingMonths}m e {lpSummary.pendingRemDays}d
              </p>
            </div>
          </div>
        </div>
      )}

      {/* Sub-navigation Tabs */}
      <div className="flex flex-wrap gap-1.5 border-b border-slate-200 pb-2">
        {[
          { id: 'importar', label: 'Importar Folhas / Extrato Antigo (IA)', icon: Sparkles },
          { id: 'ferias', label: `01. Férias (${vacations.length})`, icon: Calendar },
          { id: 'licenca', label: `02. Licença Prêmio (${quinquenios.length})`, icon: Award },
          { id: 'averbacoes', label: `03/04. Terço e Averbações (${averbacoes.length})`, icon: Clock },
          { id: 'emitir', label: `Emitir Extrato (${extracts.length})`, icon: FileCheck },
        ].map((tab) => {
          const Icon = tab.icon;
          const active = subTab === tab.id;
          return (
            <button
              key={tab.id}
              onClick={() => setSubTab(tab.id as typeof subTab)}
              className={`px-3.5 py-2 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer transition-colors ${
                active
                  ? 'bg-[#0F291E] text-white'
                  : 'bg-white border border-slate-200 text-slate-700 hover:bg-slate-50'
              }`}
            >
              <Icon className={`w-3.5 h-3.5 ${active ? 'text-[#D4AF37]' : 'text-slate-500'}`} />
              {tab.label}
            </button>
          );
        })}
      </div>

      {loading ? (
        <div className="p-8 bg-white border border-slate-200 rounded-lg text-center text-xs text-slate-500">
          Carregando registros de férias e licença prêmio...
        </div>
      ) : (
        <>
          {/* TAB 1: IMPORTAR COM IA */}
          {subTab === 'importar' && (
            <div className="bg-white border border-slate-200 rounded-lg p-6 space-y-5">
              <div>
                <h2 className="text-base font-bold text-[#0F1F18]">
                  Leitura Resumida de Folhas e Extratos Antigos pela IA
                </h2>
                <p className="text-xs text-slate-600 mt-1">
                  Diferente do Extrato de Alterações, não é necessário texto longo de publicações. Envie o{' '}
                  <strong>Extrato Antigo de Férias/LP</strong> como base ou envie separadamente a{' '}
                  <strong>Folha de Férias</strong>, <strong>Folha de Licença Prêmio</strong> ou{' '}
                  <strong>Certidão de Averbação</strong> — a IA extrai os dados resumidos e atualiza sem duplicar.
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2.5 text-xs">
                {[
                  {
                    id: 'lp_ferias_base',
                    title: 'Extrato Antigo (Base)',
                    desc: 'Importa histórico antigo de férias, LP e averbações',
                  },
                  {
                    id: 'folha_ferias',
                    title: 'Folha de Férias',
                    desc: 'Períodos aquisitivos, situação, BI e a contar de',
                  },
                  {
                    id: 'folha_licenca_premio',
                    title: 'Folha de Licença Prêmio',
                    desc: 'Qüinqüênios, BI de concessão e gozos fracionados',
                  },
                  {
                    id: 'folha_averbacao',
                    title: 'Tempo Averbado',
                    desc: 'Anos, meses e dias averbados para somar',
                  },
                  {
                    id: 'folha_ferias_lp_auto',
                    title: 'Detecção Automática',
                    desc: 'Lê férias, LP e averbações juntos',
                  },
                ].map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setDocScope(opt.id as VacationDocScope)}
                    className={`p-3 rounded-lg border text-left cursor-pointer transition-colors ${
                      docScope === opt.id
                        ? 'border-[#0F291E] bg-[#F1F5F3]'
                        : 'border-slate-200 hover:bg-slate-50'
                    }`}
                  >
                    <p className="font-bold text-[#0F1F18]">{opt.title}</p>
                    <p className="text-[11px] text-slate-600 mt-0.5">{opt.desc}</p>
                  </button>
                ))}
              </div>

              {canEdit && (
                <form onSubmit={handleImportDocuments} className="space-y-4">
                  <label className="block border-2 border-dashed border-slate-300 hover:border-[#0F291E] rounded-xl p-8 text-center cursor-pointer transition-colors bg-slate-50/50">
                    <input
                      type="file"
                      multiple
                      accept=".pdf,.docx,.doc,.png,.jpg,.jpeg,.webp,.txt"
                      onChange={(e) => {
                        const list = Array.from(e.target.files || []);
                        if (list.length > 0) setImportFiles((prev) => [...prev, ...list]);
                      }}
                      className="hidden"
                    />
                    <UploadCloud className="w-8 h-8 text-[#0F291E] mx-auto mb-2" />
                    <p className="text-sm font-semibold text-[#0F1F18]">
                      Clique para selecionar PDF, DOCX, DOC ou imagem das folhas
                    </p>
                    <p className="text-xs text-slate-500 mt-1">
                      Você pode enviar o Extrato Antigo primeiro e depois atualizar apenas com as novas folhas.
                    </p>
                  </label>

                  {importFiles.length > 0 && (
                    <div className="space-y-2">
                      <p className="text-xs font-semibold text-slate-700">
                        Arquivos prontos para leitura ({importFiles.length}):
                      </p>
                      <div className="divide-y divide-slate-100 border border-slate-200 rounded-lg bg-white">
                        {importFiles.map((f, idx) => (
                          <div
                            key={`${f.name}-${idx}`}
                            className="px-3 py-2 flex items-center justify-between text-xs"
                          >
                            <span className="font-medium text-[#0F1F18] truncate">{f.name}</span>
                            <button
                              type="button"
                              onClick={() =>
                                setImportFiles((prev) => prev.filter((_, i) => i !== idx))
                              }
                              className="text-red-600 hover:underline cursor-pointer"
                            >
                              Remover
                            </button>
                          </div>
                        ))}
                      </div>

                      <div className="flex justify-end">
                        <button
                          type="submit"
                          disabled={importing}
                          className="px-5 py-2.5 rounded-lg bg-[#0F291E] hover:bg-[#16422F] text-white text-xs font-semibold inline-flex items-center gap-2 cursor-pointer disabled:opacity-60"
                        >
                          {importing ? (
                            <>
                              <Loader2 className="w-4 h-4 animate-spin" /> Lendo Folhas com IA...
                            </>
                          ) : (
                            <>
                              <FileUp className="w-4 h-4 text-[#D4AF37]" /> Processar e Preencher
                            </>
                          )}
                        </button>
                      </div>
                    </div>
                  )}
                </form>
              )}

              {importResults && (
                <div className="space-y-2.5 pt-2 border-t border-slate-200">
                  <h3 className="text-xs font-bold text-[#0F1F18] uppercase tracking-wide">
                    Resultado da Leitura pela IA
                  </h3>
                  {importResults.map((res) => (
                    <div
                      key={res.documentId}
                      className={`p-3.5 rounded-lg border text-xs space-y-1 ${
                        res.aiError
                          ? 'bg-red-50 border-red-200 text-red-800'
                          : 'bg-emerald-50/70 border-emerald-200 text-emerald-950'
                      }`}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-bold">{res.filename}</span>
                        {res.militarName && (
                          <span className="font-semibold">
                            {res.militarRank} {res.militarName} (RG {res.militarRgPm}
                            {res.militarMatricula ? ` · Mat. ${res.militarMatricula}` : ''})
                          </span>
                        )}
                      </div>
                      {res.aiError ? (
                        <p>{res.aiError}</p>
                      ) : (
                        <p>
                          Férias: +{res.vacationsAdded || 0} novo(s), {res.vacationsUpdated || 0}{' '}
                          atualizado(s), {res.vacationsSkipped || 0} já existente(s) · Licença
                          Prêmio: +{res.quinqueniosAdded || 0} qüinqüênio(s),{' '}
                          {res.quinqueniosUpdated || 0} atualizado(s) · Averbações: +
                          {res.averbacoesAdded || 0}.
                          {res.updatedFields && res.updatedFields.length > 0
                            ? ` Campos atualizados: ${res.updatedFields.join(', ')}.`
                            : ''}
                        </p>
                      )}
                      {res.aiNotes && <p className="text-[11px] opacity-80">{res.aiNotes}</p>}
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* TAB 2: 01. FÉRIAS REGULAMENTARES */}
          {subTab === 'ferias' && militar && (
            <div className="space-y-4">
              {canEdit && (
                <form
                  onSubmit={handleSaveVacation}
                  className="bg-white border border-slate-200 rounded-lg p-4 space-y-3 text-xs"
                >
                  <div className="flex items-center justify-between">
                    <h3 className="font-bold text-[#0F1F18]">
                      {editingVacId ? 'Editar Período de Férias' : 'Adicionar Período de Férias'}
                    </h3>
                    {editingVacId && (
                      <button
                        type="button"
                        onClick={() => {
                          setEditingVacId(null);
                          setVacForm({
                            periodStart: '',
                            periodEnd: '',
                            situation: 'GOZADA',
                            bulletinNumber: '',
                            startDate: '',
                            daysTotal: 30,
                            daysEnjoyed: 30,
                          });
                        }}
                        className="text-slate-600 hover:underline cursor-pointer"
                      >
                        Cancelar edição
                      </button>
                    )}
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-3 lg:grid-cols-6 gap-2.5">
                    <div>
                      <label className="block font-semibold text-slate-700 mb-1">Início Aquisitivo *</label>
                      <input
                        type="text"
                        required
                        value={vacForm.periodStart}
                        onChange={(e) => setVacForm({ ...vacForm, periodStart: e.target.value })}
                        placeholder="01/11/2024"
                        className="w-full px-2.5 py-1.5 border border-slate-300 rounded font-mono"
                      />
                    </div>
                    <div>
                      <label className="block font-semibold text-slate-700 mb-1">Fim Aquisitivo *</label>
                      <input
                        type="text"
                        required
                        value={vacForm.periodEnd}
                        onChange={(e) => setVacForm({ ...vacForm, periodEnd: e.target.value })}
                        placeholder="31/10/2025"
                        className="w-full px-2.5 py-1.5 border border-slate-300 rounded font-mono"
                      />
                    </div>
                    <div>
                      <label className="block font-semibold text-slate-700 mb-1">Situação</label>
                      <select
                        value={vacForm.situation}
                        onChange={(e) => {
                          const sit = e.target.value;
                          setVacForm({
                            ...vacForm,
                            situation: sit,
                            daysEnjoyed: sit === 'GOZADA' ? vacForm.daysTotal : sit === 'PARCIAL' ? vacForm.daysEnjoyed : 0,
                          });
                        }}
                        className="w-full px-2.5 py-1.5 border border-slate-300 rounded bg-white"
                      >
                        <option value="GOZADA">GOZADA</option>
                        <option value="NADA_CONSTA">Nada Consta</option>
                        <option value="PENDENTE">Não Gozada (Pendente)</option>
                        <option value="PARCIAL">Parcial</option>
                      </select>
                    </div>
                    <div>
                      <label className="block font-semibold text-slate-700 mb-1">Boletim de Publicação</label>
                      <input
                        type="text"
                        value={vacForm.bulletinNumber}
                        onChange={(e) => setVacForm({ ...vacForm, bulletinNumber: e.target.value })}
                        placeholder="BI nº 3871 de 07/07/2026"
                        className="w-full px-2.5 py-1.5 border border-slate-300 rounded"
                      />
                    </div>
                    <div>
                      <label className="block font-semibold text-slate-700 mb-1">A Contar De</label>
                      <input
                        type="text"
                        value={vacForm.startDate}
                        onChange={(e) => setVacForm({ ...vacForm, startDate: e.target.value })}
                        placeholder="05/07/2026"
                        className="w-full px-2.5 py-1.5 border border-slate-300 rounded font-mono"
                      />
                    </div>
                    <div className="flex items-end">
                      <button
                        type="submit"
                        className="w-full px-3 py-1.5 rounded bg-[#0F291E] hover:bg-[#16422F] text-white font-semibold inline-flex items-center justify-center gap-1 cursor-pointer"
                      >
                        <Plus className="w-3.5 h-3.5" /> {editingVacId ? 'Salvar' : 'Adicionar'}
                      </button>
                    </div>
                  </div>
                </form>
              )}

              <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
                <div className="px-4 py-3 bg-[#F8FAF9] border-b border-slate-200 text-xs text-slate-700">
                  {vacSummary.summaryText}
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="border-b border-slate-200 bg-slate-50 text-slate-600">
                        <th className="py-2.5 px-3 font-semibold">Período Aquisitivo</th>
                        <th className="py-2.5 px-3 font-semibold">Situação</th>
                        <th className="py-2.5 px-3 font-semibold">Boletim de Publicação</th>
                        <th className="py-2.5 px-3 font-semibold">A Contar De</th>
                        {canEdit && <th className="py-2.5 px-3 text-right font-semibold">Ações</th>}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {vacations.length === 0 ? (
                        <tr>
                          <td colSpan={5} className="p-6 text-center text-slate-500">
                            Nenhum período de férias cadastrado. Importe a Folha de Férias ou adicione acima.
                          </td>
                        </tr>
                      ) : (
                        vacations.map((v) => (
                          <tr key={v.id} className="hover:bg-slate-50">
                            <td className="py-2.5 px-3 font-mono font-medium">
                              {v.periodStart} À {v.periodEnd}
                            </td>
                            <td className="py-2.5 px-3 font-semibold">
                              {v.situation === 'NADA_CONSTA' ? 'Nada Consta' : v.situation}
                            </td>
                            <td className="py-2.5 px-3">{v.bulletinNumber || 'Nada Consta'}</td>
                            <td className="py-2.5 px-3 font-mono">{v.startDate || 'Nada Consta'}</td>
                            {canEdit && (
                              <td className="py-2.5 px-3 text-right space-x-2">
                                <button
                                  type="button"
                                  onClick={() => {
                                    setEditingVacId(v.id);
                                    setVacForm({
                                      periodStart: v.periodStart,
                                      periodEnd: v.periodEnd,
                                      situation: v.situation,
                                      bulletinNumber: v.bulletinNumber,
                                      startDate: v.startDate,
                                      daysTotal: v.daysTotal,
                                      daysEnjoyed: v.daysEnjoyed,
                                    });
                                  }}
                                  className="text-[#0F291E] hover:underline inline-flex items-center gap-1 cursor-pointer"
                                >
                                  <Edit3 className="w-3.5 h-3.5" /> Editar
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleDeleteVacation(v.id)}
                                  className="text-red-600 hover:underline inline-flex items-center gap-1 cursor-pointer"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              </td>
                            )}
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}

          {/* TAB 3: 02. LICENÇA PRÊMIO */}
          {subTab === 'licenca' && militar && (
            <div className="space-y-4">
              {canEdit && (
                <form
                  onSubmit={handleSaveQuinquenio}
                  className="bg-white border border-slate-200 rounded-lg p-4 space-y-3 text-xs"
                >
                  <div className="flex items-center justify-between">
                    <h3 className="font-bold text-[#0F1F18]">
                      {editingQuinqId ? 'Editar Qüinqüênio de Licença Prêmio' : 'Adicionar Qüinqüênio'}
                    </h3>
                    {editingQuinqId && (
                      <button
                        type="button"
                        onClick={() => {
                          setEditingQuinqId(null);
                          setQuinqForm({
                            periodStart: '',
                            periodEnd: '',
                            concessionBulletin: '',
                            grantedDays: 90,
                            enjoyments: [],
                          });
                        }}
                        className="text-slate-600 hover:underline cursor-pointer"
                      >
                        Cancelar edição
                      </button>
                    )}
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-4 gap-2.5">
                    <div>
                      <label className="block font-semibold text-slate-700 mb-1">Início Qüinqüênio *</label>
                      <input
                        type="text"
                        required
                        value={quinqForm.periodStart}
                        onChange={(e) => setQuinqForm({ ...quinqForm, periodStart: e.target.value })}
                        placeholder="01/11/2014"
                        className="w-full px-2.5 py-1.5 border border-slate-300 rounded font-mono"
                      />
                    </div>
                    <div>
                      <label className="block font-semibold text-slate-700 mb-1">Fim Qüinqüênio *</label>
                      <input
                        type="text"
                        required
                        value={quinqForm.periodEnd}
                        onChange={(e) => setQuinqForm({ ...quinqForm, periodEnd: e.target.value })}
                        placeholder="31/10/2019"
                        className="w-full px-2.5 py-1.5 border border-slate-300 rounded font-mono"
                      />
                    </div>
                    <div>
                      <label className="block font-semibold text-slate-700 mb-1">BI de Concessão</label>
                      <input
                        type="text"
                        value={quinqForm.concessionBulletin}
                        onChange={(e) =>
                          setQuinqForm({ ...quinqForm, concessionBulletin: e.target.value })
                        }
                        placeholder="BI nº 2910 de 26/Abr/22"
                        className="w-full px-2.5 py-1.5 border border-slate-300 rounded"
                      />
                    </div>
                    <div>
                      <label className="block font-semibold text-slate-700 mb-1">Dias Concedidos</label>
                      <input
                        type="number"
                        min={0}
                        value={quinqForm.grantedDays}
                        onChange={(e) =>
                          setQuinqForm({ ...quinqForm, grantedDays: Number(e.target.value) || 0 })
                        }
                        className="w-full px-2.5 py-1.5 border border-slate-300 rounded font-mono"
                      />
                    </div>
                  </div>

                  {/* Enjoyments sub-list builder */}
                  <div className="p-3 bg-slate-50 border border-slate-200 rounded-lg space-y-2">
                    <p className="font-semibold text-slate-700">
                      Gozos fracionados deste qüinqüênio ({quinqForm.enjoyments.length}):
                    </p>
                    {quinqForm.enjoyments.map((ej, idx) => (
                      <div
                        key={idx}
                        className="flex items-center justify-between bg-white px-2.5 py-1.5 rounded border border-slate-200"
                      >
                        <span>{formatQuinquenioEnjoymentLine(ej)}</span>
                        <button
                          type="button"
                          onClick={() =>
                            setQuinqForm((prev) => ({
                              ...prev,
                              enjoyments: prev.enjoyments.filter((_, i) => i !== idx),
                            }))
                          }
                          className="text-red-600 hover:underline cursor-pointer"
                        >
                          Remover
                        </button>
                      </div>
                    ))}
                    <div className="grid grid-cols-1 sm:grid-cols-4 gap-2 pt-1">
                      <input
                        type="number"
                        min={1}
                        value={newEnjoymentDraft.days}
                        onChange={(e) =>
                          setNewEnjoymentDraft({ ...newEnjoymentDraft, days: Number(e.target.value) || 0 })
                        }
                        placeholder="Dias (ex: 30)"
                        className="px-2.5 py-1.5 border border-slate-300 rounded bg-white"
                      />
                      <input
                        type="text"
                        value={newEnjoymentDraft.bulletin}
                        onChange={(e) =>
                          setNewEnjoymentDraft({ ...newEnjoymentDraft, bulletin: e.target.value })
                        }
                        placeholder="BI nº 2946 de 15/06/2022"
                        className="px-2.5 py-1.5 border border-slate-300 rounded bg-white"
                      />
                      <input
                        type="text"
                        value={newEnjoymentDraft.startDate}
                        onChange={(e) =>
                          setNewEnjoymentDraft({ ...newEnjoymentDraft, startDate: e.target.value })
                        }
                        placeholder="A contar de (12/07/2022)"
                        className="px-2.5 py-1.5 border border-slate-300 rounded bg-white font-mono"
                      />
                      <button
                        type="button"
                        onClick={handleAddEnjoymentToForm}
                        className="px-3 py-1.5 rounded border border-[#0F291E] text-[#0F291E] font-semibold hover:bg-[#F1F5F3] cursor-pointer"
                      >
                        + Incluir Gozo
                      </button>
                    </div>
                  </div>

                  <div className="flex justify-end">
                    <button
                      type="submit"
                      className="px-4 py-2 rounded bg-[#0F291E] hover:bg-[#16422F] text-white font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      <Save className="w-3.5 h-3.5" />
                      {editingQuinqId ? 'Atualizar Qüinqüênio' : 'Salvar Qüinqüênio'}
                    </button>
                  </div>
                </form>
              )}

              <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
                <div className="px-4 py-3 bg-[#F8FAF9] border-b border-slate-200 text-xs text-slate-700">
                  {lpSummary.summaryText}
                </div>
                <div className="divide-y divide-slate-200">
                  {quinquenios.length === 0 ? (
                    <p className="p-6 text-center text-xs text-slate-500">
                      Nenhum qüinqüênio cadastrado. Importe a Folha de Licença Prêmio ou adicione acima.
                    </p>
                  ) : (
                    quinquenios.map((q) => (
                      <div key={q.id} className="p-4 flex flex-wrap justify-between gap-4 text-xs">
                        <div className="space-y-1">
                          <p className="font-bold text-[#0F1F18]">
                            Quinquênio de {q.periodStart} à {q.periodEnd} ({q.grantedDays}d concedidos)
                          </p>
                          <p className="text-slate-600">
                            Concessão: {q.concessionBulletin || 'Não informada'}
                          </p>
                          <div className="pt-1 space-y-0.5 text-slate-800">
                            {q.enjoyments.length === 0 ? (
                              <p className="text-slate-500">Sem gozos registrados.</p>
                            ) : (
                              q.enjoyments.map((ej, idx) => (
                                <p key={idx}>• {formatQuinquenioEnjoymentLine(ej)}</p>
                              ))
                            )}
                          </div>
                        </div>
                        {canEdit && (
                          <div className="flex items-start gap-2">
                            <button
                              type="button"
                              onClick={() => {
                                setEditingQuinqId(q.id);
                                setQuinqForm({
                                  periodStart: q.periodStart,
                                  periodEnd: q.periodEnd,
                                  concessionBulletin: q.concessionBulletin,
                                  grantedDays: q.grantedDays,
                                  enjoyments: [...q.enjoyments],
                                });
                              }}
                              className="text-[#0F291E] hover:underline font-semibold cursor-pointer"
                            >
                              Editar
                            </button>
                            <button
                              type="button"
                              onClick={() => handleDeleteQuinquenio(q.id)}
                              className="text-red-600 hover:underline font-semibold cursor-pointer"
                            >
                              Excluir
                            </button>
                          </div>
                        )}
                      </div>
                    ))
                  )}
                </div>
              </div>
            </div>
          )}

          {/* TAB 4: 03. TERÇO & 04. AVERBAÇÕES */}
          {subTab === 'averbacoes' && militar && (
            <div className="space-y-5">
              {/* 03. Terço Constitucional */}
              <div className="bg-white border border-slate-200 rounded-lg p-4 space-y-3 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="font-bold text-[#0F1F18]">
                    03. Terço Constitucional de Férias
                  </h3>
                  {canEdit && (
                    <button
                      type="button"
                      onClick={() => setTercoNote(DEFAULT_TERCO_CONSTITUCIONAL_NOTE)}
                      className="text-[#0F291E] hover:underline cursor-pointer"
                    >
                      Usar texto padrão
                    </button>
                  )}
                </div>
                <textarea
                  rows={2}
                  value={tercoNote}
                  onChange={(e) => setTercoNote(e.target.value)}
                  disabled={!canEdit}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg"
                />
                {canEdit && (
                  <div className="flex justify-end">
                    <button
                      type="button"
                      onClick={handleSaveTercoNote}
                      disabled={savingTerco}
                      className="px-4 py-1.5 rounded bg-[#0F291E] hover:bg-[#16422F] text-white font-semibold cursor-pointer"
                    >
                      {savingTerco ? 'Salvando...' : 'Salvar Texto do Terço'}
                    </button>
                  </div>
                )}
              </div>

              {/* 04. Averbações */}
              {canEdit && (
                <form
                  onSubmit={handleAddAverbacao}
                  className="bg-white border border-slate-200 rounded-lg p-4 space-y-3 text-xs"
                >
                  <h3 className="font-bold text-[#0F1F18]">
                    04. Adicionar Tempo Averbado (somado automaticamente ao tempo de serviço)
                  </h3>
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-2.5">
                    <div className="lg:col-span-2">
                      <label className="block font-semibold text-slate-700 mb-1">Descrição *</label>
                      <input
                        type="text"
                        required
                        value={avForm.description}
                        onChange={(e) => setAvForm({ ...avForm, description: e.target.value })}
                        placeholder="Ex: Serviço Militar Obrigatório / Tempo INSS"
                        className="w-full px-2.5 py-1.5 border border-slate-300 rounded"
                      />
                    </div>
                    <div>
                      <label className="block font-semibold text-slate-700 mb-1">Origem</label>
                      <input
                        type="text"
                        value={avForm.origin}
                        onChange={(e) => setAvForm({ ...avForm, origin: e.target.value })}
                        placeholder="Exército / INSS"
                        className="w-full px-2.5 py-1.5 border border-slate-300 rounded"
                      />
                    </div>
                    <div className="grid grid-cols-3 gap-1.5">
                      <div>
                        <label className="block font-semibold text-slate-700 mb-1">Anos</label>
                        <input
                          type="number"
                          min={0}
                          value={avForm.years}
                          onChange={(e) => setAvForm({ ...avForm, years: Number(e.target.value) || 0 })}
                          className="w-full px-2 py-1.5 border border-slate-300 rounded font-mono"
                        />
                      </div>
                      <div>
                        <label className="block font-semibold text-slate-700 mb-1">Meses</label>
                        <input
                          type="number"
                          min={0}
                          max={11}
                          value={avForm.months}
                          onChange={(e) => setAvForm({ ...avForm, months: Number(e.target.value) || 0 })}
                          className="w-full px-2 py-1.5 border border-slate-300 rounded font-mono"
                        />
                      </div>
                      <div>
                        <label className="block font-semibold text-slate-700 mb-1">Dias</label>
                        <input
                          type="number"
                          min={0}
                          max={29}
                          value={avForm.days}
                          onChange={(e) => setAvForm({ ...avForm, days: Number(e.target.value) || 0 })}
                          className="w-full px-2 py-1.5 border border-slate-300 rounded font-mono"
                        />
                      </div>
                    </div>
                    <div>
                      <label className="block font-semibold text-slate-700 mb-1">Boletim (BI/BGE)</label>
                      <input
                        type="text"
                        value={avForm.bulletinNumber}
                        onChange={(e) => setAvForm({ ...avForm, bulletinNumber: e.target.value })}
                        placeholder="BGE nº 102/2018"
                        className="w-full px-2.5 py-1.5 border border-slate-300 rounded"
                      />
                    </div>
                    <div className="flex items-end">
                      <button
                        type="submit"
                        className="w-full px-3 py-1.5 rounded bg-[#0F291E] hover:bg-[#16422F] text-white font-semibold inline-flex items-center justify-center gap-1 cursor-pointer"
                      >
                        <Plus className="w-3.5 h-3.5" /> Somar Averbação
                      </button>
                    </div>
                  </div>
                </form>
              )}

              <div className="bg-white border border-slate-200 rounded-lg divide-y divide-slate-100 text-xs">
                {averbacoes.length === 0 ? (
                  <p className="p-6 text-center text-slate-500">
                    Não possui tempo averbado registrado. Tempo total equivale apenas ao efetivo serviço PMMT ({serviceTime.formattedEffective}).
                  </p>
                ) : (
                  averbacoes.map((av) => (
                    <div key={av.id} className="p-4 flex items-center justify-between gap-4">
                      <div>
                        <p className="font-bold text-[#0F1F18]">
                          {av.origin ? `${av.origin} – ` : ''}
                          {av.description}
                        </p>
                        <p className="text-slate-600 mt-0.5">
                          Tempo: {av.years} ano(s), {av.months} mês(es), {av.days} dia(s)
                          {av.bulletinNumber ? ` · ${av.bulletinNumber}` : ''}
                        </p>
                      </div>
                      {canEdit && (
                        <button
                          type="button"
                          onClick={() => handleDeleteAverbacao(av.id)}
                          className="text-red-600 hover:underline font-semibold cursor-pointer"
                        >
                          Remover
                        </button>
                      )}
                    </div>
                  ))
                )}
              </div>
            </div>
          )}

          {/* TAB 5: EMITIR EXTRATO OFICIAL */}
          {subTab === 'emitir' && militar && (
            <div className="space-y-6">
              <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-4 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h2 className="text-base font-bold text-[#0F1F18]">
                      Parâmetros do Extrato de Férias e Licença Prêmio
                    </h2>
                    <p className="text-slate-600 mt-0.5">
                      O tempo de serviço ({serviceTime.formattedTotal}) já soma efetivo serviço + averbações até {referenceDate}.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setShowPreview((p) => !p)}
                    className="px-3 py-1.5 rounded-lg border border-slate-300 text-slate-700 font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <Eye className="w-3.5 h-3.5" />
                    {showPreview ? 'Ocultar Pré-visualização' : 'Mostrar Pré-visualização'}
                  </button>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
                  <div className="md:col-span-2 lg:col-span-1">
                    <label className="block font-semibold text-slate-700 mb-1">
                      Cabeçalho Institucional (1 linha por item)
                    </label>
                    <textarea
                      rows={4}
                      value={headerLinesText}
                      onChange={(e) => setHeaderLinesText(e.target.value)}
                      className="w-full px-2.5 py-1.5 border border-slate-300 rounded font-medium"
                    />
                  </div>

                  <div className="space-y-2.5">
                    <div>
                      <label className="block font-semibold text-slate-700 mb-1">Divisão / Seção</label>
                      <input
                        type="text"
                        value={divisionLabel}
                        onChange={(e) => setDivisionLabel(e.target.value)}
                        className="w-full px-2.5 py-1.5 border border-slate-300 rounded"
                      />
                    </div>
                    <div>
                      <label className="block font-semibold text-slate-700 mb-1">
                        Data Base p/ Contagem do Tempo (DD/MM/AAAA)
                      </label>
                      <input
                        type="text"
                        value={referenceDate}
                        onChange={(e) => setReferenceDate(e.target.value)}
                        className="w-full px-2.5 py-1.5 border border-slate-300 rounded font-mono"
                      />
                    </div>
                    <div>
                      <label className="block font-semibold text-slate-700 mb-1">Local e Data (Quadro Inferior)</label>
                      <div className="grid grid-cols-2 gap-1.5">
                        <input
                          type="text"
                          value={unitLocation}
                          onChange={(e) => setUnitLocation(e.target.value)}
                          className="px-2 py-1.5 border border-slate-300 rounded"
                        />
                        <input
                          type="text"
                          value={locationDate}
                          onChange={(e) => setLocationDate(e.target.value)}
                          className="px-2 py-1.5 border border-slate-300 rounded"
                        />
                      </div>
                    </div>
                  </div>

                  <div className="space-y-2.5">
                    <p className="font-bold text-[#0F1F18]">Pesquisado e Digitado por (Usuário Logado)</p>
                    <div className="grid grid-cols-3 gap-1.5">
                      <input
                        type="text"
                        value={drafterRank}
                        onChange={(e) => setDrafterRank(e.target.value)}
                        placeholder="Posto"
                        className="px-2 py-1.5 border border-slate-300 rounded"
                      />
                      <input
                        type="text"
                        value={drafterName}
                        onChange={(e) => setDrafterName(e.target.value)}
                        placeholder="Nome completo"
                        className="col-span-2 px-2 py-1.5 border border-slate-300 rounded"
                      />
                    </div>
                    <div className="grid grid-cols-2 gap-1.5">
                      <input
                        type="text"
                        value={drafterTitle}
                        onChange={(e) => setDrafterTitle(e.target.value)}
                        placeholder="Cargo / Função"
                        className="px-2 py-1.5 border border-slate-300 rounded"
                      />
                      <input
                        type="text"
                        value={drafterUnitTag}
                        onChange={(e) => setDrafterUnitTag(e.target.value)}
                        placeholder="Sigla (ex: NPMSDC/17°BPM/PMMT)"
                        className="px-2 py-1.5 border border-slate-300 rounded"
                      />
                    </div>

                    <p className="font-bold text-[#0F1F18] pt-1">Visto (Comandante)</p>
                    <div className="grid grid-cols-3 gap-1.5">
                      <input
                        type="text"
                        value={cmdRank}
                        onChange={(e) => setCmdRank(e.target.value)}
                        placeholder="Posto"
                        className="px-2 py-1.5 border border-slate-300 rounded"
                      />
                      <input
                        type="text"
                        value={cmdName}
                        onChange={(e) => setCmdName(e.target.value)}
                        placeholder="Nome do Comandante"
                        className="col-span-2 px-2 py-1.5 border border-slate-300 rounded"
                      />
                    </div>
                    <input
                      type="text"
                      value={cmdTitle}
                      onChange={(e) => setCmdTitle(e.target.value)}
                      placeholder="Cargo do Comandante"
                      className="w-full px-2 py-1.5 border border-slate-300 rounded"
                    />
                  </div>
                </div>

                {/* Contador de Certidão */}
                <div className="p-3.5 rounded-lg border border-emerald-200 bg-[#F4F9F6] space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <p className="font-bold text-[#0F1F18]">
                        Contador de Certidão ({certYear})
                      </p>
                      <p className="text-[11px] text-slate-600">
                        {certLastNumber > 0
                          ? `Última emitida: nº ${String(certLastNumber).padStart(2, '0')}/${certYear}. A próxima será incrementada automaticamente ao gerar.`
                          : `Nenhuma certidão emitida em ${certYear}. Ajuste o número inicial se já houver certidões anteriores.`}
                      </p>
                    </div>
                    <span className="px-2.5 py-1 rounded bg-white border border-emerald-300 font-bold underline text-[#0F1F18]">
                      {certificateCode}
                    </span>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-4 gap-2 items-end">
                    <div>
                      <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                        Nº desta Certidão
                      </label>
                      <input
                        type="number"
                        min={1}
                        value={certNumber}
                        onChange={(e) => setCertNumber(Math.max(1, Number(e.target.value) || 1))}
                        className="w-full px-2.5 py-1.5 bg-white border border-slate-300 rounded font-mono font-bold"
                      />
                    </div>
                    <div className="sm:col-span-2">
                      <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                        Sigla / Unidade da Certidão
                      </label>
                      <input
                        type="text"
                        value={certUnitSuffix}
                        onChange={(e) => setCertUnitSuffix(e.target.value)}
                        placeholder={DEFAULT_CERTIFICATE_UNIT_SUFFIX}
                        className="w-full px-2.5 py-1.5 bg-white border border-slate-300 rounded font-mono"
                      />
                    </div>
                    <div className="flex gap-1.5">
                      <div className="w-20">
                        <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                          Ano
                        </label>
                        <input
                          type="number"
                          min={2000}
                          max={2100}
                          value={certYear}
                          onChange={(e) =>
                            setCertYear(Number(e.target.value) || new Date().getFullYear())
                          }
                          className="w-full px-2 py-1.5 bg-white border border-slate-300 rounded font-mono"
                        />
                      </div>
                      {canEdit && (
                        <button
                          type="button"
                          onClick={handleSaveCounter}
                          disabled={savingCounter}
                          title="Salvar este número como ponto de partida do contador"
                          className="flex-1 px-2.5 py-1.5 rounded bg-white hover:bg-emerald-50 border border-emerald-400 text-[#0F291E] font-semibold inline-flex items-center justify-center gap-1 cursor-pointer disabled:opacity-60"
                        >
                          {savingCounter ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          ) : (
                            <Save className="w-3.5 h-3.5" />
                          )}
                          Ajustar
                        </button>
                      )}
                    </div>
                  </div>
                </div>

                {canEdit && (
                  <div className="flex justify-end pt-2 border-t border-slate-200">
                    <button
                      type="button"
                      onClick={handleGenerateExtract}
                      disabled={generating}
                      className="px-5 py-2.5 rounded-lg bg-[#0F291E] hover:bg-[#16422F] text-white font-semibold inline-flex items-center gap-2 cursor-pointer disabled:opacity-60"
                    >
                      {generating ? (
                        <>
                          <Loader2 className="w-4 h-4 animate-spin" /> Gerando PDF e DOCX...
                        </>
                      ) : (
                        <>
                          <FileCheck className="w-4 h-4 text-[#D4AF37]" /> Gerar Extrato Oficial (PDF e DOCX)
                        </>
                      )}
                    </button>
                  </div>
                )}
              </div>

              {/* Extracts Download History */}
              {extracts.length > 0 && (
                <div className="bg-white border border-slate-200 rounded-lg divide-y divide-slate-100">
                  <div className="px-4 py-2.5 bg-[#F8FAF9] text-xs font-bold text-[#0F1F18]">
                    Extratos de Férias e Licença Prêmio Gerados ({extracts.length})
                  </div>
                  {extracts.map((ext) => (
                    <div
                      key={ext.id}
                      className="p-3.5 flex flex-wrap items-center justify-between gap-3 text-xs"
                    >
                      <div>
                        <p className="font-bold text-[#0F1F18] flex flex-wrap items-center gap-2">
                          {ext.certificateCode && (
                            <span className="px-2 py-0.5 rounded bg-[#E6F4EC] text-[#0F291E] font-mono text-[11px]">
                              {ext.certificateCode}
                            </span>
                          )}
                          <span>{ext.title}</span>
                        </p>
                        <p className="text-slate-500 mt-0.5">
                          Tempo total apurado: <span className="font-mono font-semibold">{ext.serviceTimeFormatted}</span> ·
                          Emitido em {new Date(ext.createdAt).toLocaleString('pt-BR')} por {ext.generatedBy}
                        </p>
                      </div>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() =>
                            apiDownload(
                              `/api/vacations/extracts/${ext.id}/download/pdf`,
                              `${militar.rank}_${militar.fullName}_Ferias_LP.pdf`
                            )
                          }
                          className="px-3 py-1.5 rounded border border-red-200 bg-red-50 hover:bg-red-100 text-red-800 font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                        >
                          <Download className="w-3.5 h-3.5" /> Baixar PDF
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            apiDownload(
                              `/api/vacations/extracts/${ext.id}/download/docx`,
                              `${militar.rank}_${militar.fullName}_Ferias_LP.docx`
                            )
                          }
                          className="px-3 py-1.5 rounded border border-blue-200 bg-blue-50 hover:bg-blue-100 text-blue-800 font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                        >
                          <FileText className="w-3.5 h-3.5" /> Baixar DOCX
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}

              {/* Live Preview */}
              {showPreview && (
                <VacationLpPreview
                  militar={militar}
                  vacations={vacations}
                  quinquenios={quinquenios}
                  averbacoes={averbacoes}
                  headerLines={headerLinesArray}
                  divisionLabel={divisionLabel}
                  certificateCode={certificateCode}
                  referenceDate={referenceDate}
                  unitLocation={unitLocation}
                  locationDate={locationDate}
                  tercoNote={tercoNote}
                  commanderName={cmdName}
                  commanderRank={cmdRank}
                  commanderTitle={cmdTitle}
                  drafterName={drafterName}
                  drafterRank={drafterRank}
                  drafterTitle={drafterTitle}
                  drafterUnitTag={drafterUnitTag}
                />
              )}
            </div>
          )}

          {!militar && subTab !== 'importar' && (
            <div className="p-8 bg-white border border-slate-200 rounded-lg text-center text-xs text-slate-600">
              Selecione um militar no topo ou importe uma folha / extrato antigo na aba "Importar Folhas / Extrato Antigo (IA)".
            </div>
          )}
        </>
      )}
    </div>
  );
}
