import React, { useEffect, useMemo, useState } from 'react';
import {
  Archive,
  CheckSquare,
  Download,
  FileCheck,
  Folder as FolderIcon,
  Layers,
  Square,
} from 'lucide-react';
import { apiDownload, apiJson } from '../lib/api';
import type { AuthUser, Folder, Militar, SystemSettings, UserRole } from '../types/pmmt';

interface EnrichedMilitar extends Militar {
  documentsCount?: number;
  totalRecords?: number;
}

interface ExtractItem {
  id: string;
  militarId: string;
  militarName: string;
  militarRgPm: string;
  militarRank: string;
  mode: 'sem_alteracoes' | 'com_alteracoes';
  version?: number;
  title: string;
  generatedBy: string;
  createdAt: string;
}

interface BatchExtractsViewProps {
  folders: Folder[];
  militares: EnrichedMilitar[];
  settings: SystemSettings;
  currentUser: AuthUser;
  userRole: UserRole;
  onDataChanged: () => void;
}

export function BatchExtractsView({
  folders,
  militares,
  settings,
  currentUser,
  userRole,
  onDataChanged,
}: BatchExtractsViewProps) {
  const canEdit = userRole === 'administrador' || userRole === 'operador';

  const [selectedFolderId, setSelectedFolderId] = useState<string>('');
  const [selectedMilIds, setSelectedMilIds] = useState<string[]>([]);
  const [requireImportedSheet, setRequireImportedSheet] = useState(false);
  const [confirmedBatch, setConfirmedBatch] = useState(false);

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

  const [generating, setGenerating] = useState(false);
  const [batchResult, setBatchResult] = useState<{
    generated: ExtractItem[];
    skipped: Array<{ militarId: string; reason: string }>;
  } | null>(null);

  const [allExtracts, setAllExtracts] = useState<ExtractItem[]>([]);
  const [selectedExtractIds, setSelectedExtractIds] = useState<string[]>([]);
  const [error, setError] = useState('');

  const loadExtracts = async () => {
    try {
      const data = await apiJson<{ extracts: ExtractItem[] }>('/api/extracts');
      setAllExtracts(data.extracts);
    } catch {
      // handled gracefully
    }
  };

  useEffect(() => {
    loadExtracts();
  }, []);

  const activeMilitares = useMemo(
    () => militares.filter((m) => !m.archived),
    [militares]
  );

  const displayedMilitares = useMemo(() => {
    if (!selectedFolderId) return activeMilitares;
    return activeMilitares.filter((m) => m.folderId === selectedFolderId);
  }, [activeMilitares, selectedFolderId]);

  const toggleMilitar = (id: string) => {
    setSelectedMilIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  const selectAllVisible = () => {
    const ids = displayedMilitares.map((m) => m.id);
    setSelectedMilIds(ids);
  };

  const clearSelection = () => setSelectedMilIds([]);

  const handleGenerateBatch = async () => {
    if (!confirmedBatch || selectedMilIds.length === 0) return;
    setGenerating(true);
    setError('');
    setBatchResult(null);

    try {
      const res = await apiJson<{
        generated: ExtractItem[];
        skipped: Array<{ militarId: string; reason: string }>;
      }>('/api/extracts/batch', {
        method: 'POST',
        body: JSON.stringify({
          militarIds: selectedMilIds,
          confirmed: true,
          requireImportedSheet,
          locationDate,
          commanderName: cmdName,
          commanderRank: cmdRank,
          commanderRgPm: cmdRgPm,
          commanderTitle: cmdTitle,
          drafterName,
          drafterRank,
          drafterRgPm,
          drafterTitle,
        }),
      });
      setBatchResult(res);
      setConfirmedBatch(false);
      await loadExtracts();
      onDataChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao processar geração em lote.');
    } finally {
      setGenerating(false);
    }
  };

  const handleDownloadZip = async (ids: string[], format: 'pdf' | 'docx' | 'both') => {
    if (ids.length === 0) return;
    setError('');
    try {
      await apiDownload('/api/extracts/batch-zip', 'extratos_pmmt_lote.zip', {
        method: 'POST',
        body: JSON.stringify({ extractIds: ids, format }),
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao gerar pacote ZIP.');
    }
  };

  return (
    <div className="space-y-6">
      <div className="pb-4 border-b border-slate-200">
        <h1 className="text-2xl font-bold text-[#0F1F18]">
          Geração em Lote e Exportação de Extratos
        </h1>
        <p className="text-sm text-slate-600 mt-1">
          Selecione uma pasta (ex: SOLDADOS) ou marque múltiplos militares para processar e gerar os Extratos de Alterações individualmente, sem mistura de dados.
        </p>
      </div>

      {error && (
        <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-red-800 text-sm">
          {error}
        </div>
      )}

      {canEdit && (
        <div className="bg-white border border-slate-200 rounded-lg p-6 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-3">
              <div className="flex items-center gap-2">
                <FolderIcon className="w-4 h-4 text-[#0F291E]" />
                <select
                  value={selectedFolderId}
                  onChange={(e) => {
                    setSelectedFolderId(e.target.value);
                    setSelectedMilIds([]);
                  }}
                  className="px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white"
                >
                  <option value="">Todos os militares ativos</option>
                  {folders
                    .filter((f) => !f.archived)
                    .map((f) => (
                      <option key={f.id} value={f.id}>
                        Pasta: {f.name}
                      </option>
                    ))}
                </select>
              </div>

              <button
                type="button"
                onClick={selectAllVisible}
                className="px-3 py-1.5 text-xs font-semibold rounded-lg border border-slate-300 hover:bg-slate-50 cursor-pointer"
              >
                Selecionar Todos ({displayedMilitares.length})
              </button>
              <button
                type="button"
                onClick={clearSelection}
                className="px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-50 cursor-pointer"
              >
                Limpar Seleção
              </button>
            </div>

            <span className="text-xs font-semibold text-[#0F291E] tabular-nums">
              {selectedMilIds.length} selecionado(s)
            </span>
          </div>

          <div className="max-h-72 overflow-y-auto border border-slate-200 rounded-lg divide-y divide-slate-100">
            {displayedMilitares.length === 0 ? (
              <p className="p-6 text-center text-xs text-slate-500">
                Nenhum militar encontrado nesta pasta.
              </p>
            ) : (
              displayedMilitares.map((m) => {
                const checked = selectedMilIds.includes(m.id);
                return (
                  <label
                    key={m.id}
                    className="px-4 py-2.5 flex items-center justify-between gap-3 text-xs hover:bg-slate-50 cursor-pointer"
                  >
                    <div className="flex items-center gap-3">
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => toggleMilitar(m.id)}
                        className="rounded border-slate-300"
                      />
                      <div>
                        <span className="font-semibold text-[#0F1F18]">
                          {m.rank} {m.fullName}
                        </span>
                        <span className="text-slate-500 ml-2 font-mono tabular-nums">
                          RG PM {m.rgPm}
                        </span>
                      </div>
                    </div>
                    <span className="text-slate-500 tabular-nums">
                      {(m.documentsCount ?? 0) > 0
                        ? `${m.documentsCount} folha(s) · ${m.totalRecords ?? 0} reg.`
                        : 'Sem folha importada'}
                    </span>
                  </label>
                );
              })
            )}
          </div>

          <div className="space-y-3 pt-2 text-xs">
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 p-3.5 rounded-lg bg-[#F8FAF9] border border-slate-200">
              <div className="sm:col-span-2 lg:col-span-4 font-semibold text-[#0F1F18]">
                Comandante (Assinatura Final)
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Data</label>
                <input
                  type="text"
                  value={locationDate}
                  onChange={(e) => setLocationDate(e.target.value)}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg bg-white"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Comandante</label>
                <input
                  type="text"
                  value={cmdName}
                  onChange={(e) => setCmdName(e.target.value)}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg bg-white"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Posto / RG PM</label>
                <div className="flex gap-1.5">
                  <input
                    type="text"
                    value={cmdRank}
                    onChange={(e) => setCmdRank(e.target.value)}
                    className="w-1/2 px-2.5 py-2 border border-slate-300 rounded-lg bg-white"
                  />
                  <input
                    type="text"
                    value={cmdRgPm}
                    onChange={(e) => setCmdRgPm(e.target.value)}
                    className="w-1/2 px-2.5 py-2 border border-slate-300 rounded-lg bg-white"
                  />
                </div>
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Cargo do Comandante</label>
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
                  Responsável pela Confecção (Usuário Conectado)
                </span>
                <span className="text-[11px] text-slate-500">
                  @{currentUser.username}
                </span>
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Posto/Grad.</label>
                <input
                  type="text"
                  value={drafterRank}
                  onChange={(e) => setDrafterRank(e.target.value)}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg bg-white"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Nome do Responsável</label>
                <input
                  type="text"
                  value={drafterName}
                  onChange={(e) => setDrafterName(e.target.value)}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg bg-white"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">RG PM (opcional)</label>
                <input
                  type="text"
                  value={drafterRgPm}
                  onChange={(e) => setDrafterRgPm(e.target.value)}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg bg-white"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Função / Setor (opcional)</label>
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

          <div className="pt-3 border-t border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="space-y-1.5">
              <label className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={requireImportedSheet}
                  onChange={(e) => setRequireImportedSheet(e.target.checked)}
                  className="rounded border-slate-300"
                />
                Exigir que o militar possua Folha de Alterações importada (pular os demais)
              </label>
              <label className="flex items-center gap-2 text-xs font-medium text-[#0F1F18] cursor-pointer">
                <input
                  type="checkbox"
                  checked={confirmedBatch}
                  onChange={(e) => setConfirmedBatch(e.target.checked)}
                  className="rounded border-slate-300"
                />
                Confirmo a conferência dos cadastros selecionados para emissão do lote.
              </label>
            </div>

            <button
              onClick={handleGenerateBatch}
              disabled={!confirmedBatch || selectedMilIds.length === 0 || generating}
              className="px-5 py-2.5 rounded-lg bg-[#0F291E] hover:bg-[#16422F] text-white text-xs font-semibold disabled:opacity-50 inline-flex items-center gap-2 cursor-pointer shrink-0"
            >
              <Layers className="w-4 h-4 text-[#D4AF37]" />
              {generating ? 'Gerando Lote...' : `Gerar Extratos do Lote (${selectedMilIds.length})`}
            </button>
          </div>
        </div>
      )}

      {batchResult && (
        <div className="bg-white border border-slate-200 rounded-lg p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="text-base font-semibold text-[#0F1F18]">
              Lote Concluído: {batchResult.generated.length} gerado(s)
              {batchResult.skipped.length > 0
                ? ` · ${batchResult.skipped.length} ignorado(s)`
                : ''}
            </h2>
            {batchResult.generated.length > 0 && (
              <button
                onClick={() =>
                  handleDownloadZip(
                    batchResult.generated.map((g) => g.id),
                    'both'
                  )
                }
                className="px-4 py-2 rounded-lg bg-[#0F291E] text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Archive className="w-3.5 h-3.5 text-[#D4AF37]" /> Baixar Lote em ZIP (PDF + DOCX)
              </button>
            )}
          </div>

          {batchResult.generated.length > 0 && (
            <div className="divide-y divide-slate-100 border border-slate-200 rounded-lg">
              {batchResult.generated.map((ext) => (
                <div
                  key={ext.id}
                  className="px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs"
                >
                  <div>
                    <span className="font-semibold text-[#0F1F18]">
                      {ext.militarRank} {ext.militarName}
                    </span>
                    <span className="text-slate-500 font-mono ml-2">RG PM {ext.militarRgPm}</span>
                    <span className="text-slate-500 ml-2">
                      · {ext.mode === 'sem_alteracoes' ? 'Sem Alterações' : 'Com Alterações'}
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      onClick={() =>
                        apiDownload(
                          `/api/extracts/${ext.id}/download/pdf`,
                          `Extrato_${ext.militarRgPm}_v${ext.version || 1}.pdf`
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
                          `Extrato_${ext.militarRgPm}_v${ext.version || 1}.docx`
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
          )}

          {batchResult.skipped.length > 0 && (
            <div className="p-3 rounded-lg bg-amber-50 border border-amber-200 text-xs text-amber-900 space-y-1">
              {batchResult.skipped.map((s, idx) => (
                <p key={idx}>
                  Militar {s.militarId}: {s.reason}
                </p>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Histórico de Extratos Gerados */}
      <div className="bg-white border border-slate-200 rounded-lg p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-base font-semibold text-[#0F1F18] flex items-center gap-2">
            <FileCheck className="w-4 h-4 text-[#0F291E]" />
            Histórico de Extratos Gerados ({allExtracts.length})
          </h2>

          {selectedExtractIds.length > 0 && (
            <div className="flex items-center gap-2">
              <button
                onClick={() => handleDownloadZip(selectedExtractIds, 'pdf')}
                className="px-3 py-1.5 text-xs font-semibold rounded-lg border border-slate-300 hover:bg-slate-50 cursor-pointer"
              >
                ZIP (Somente PDF)
              </button>
              <button
                onClick={() => handleDownloadZip(selectedExtractIds, 'both')}
                className="px-3 py-1.5 text-xs font-semibold rounded-lg bg-[#0F291E] text-white cursor-pointer"
              >
                ZIP Completo ({selectedExtractIds.length})
              </button>
            </div>
          )}
        </div>

        {allExtracts.length === 0 ? (
          <p className="text-sm text-slate-500">Nenhum extrato emitido até o momento.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-200 text-slate-500">
                  <th className="py-2.5 pr-3 w-8">
                    <button
                      type="button"
                      onClick={() =>
                        setSelectedExtractIds(
                          selectedExtractIds.length === allExtracts.length
                            ? []
                            : allExtracts.map((e) => e.id)
                        )
                      }
                      className="cursor-pointer"
                    >
                      {selectedExtractIds.length === allExtracts.length ? (
                        <CheckSquare className="w-4 h-4 text-[#0F291E]" />
                      ) : (
                        <Square className="w-4 h-4" />
                      )}
                    </button>
                  </th>
                  <th className="py-2.5 pr-4 font-semibold">Militar</th>
                  <th className="py-2.5 pr-4 font-semibold">RG PM</th>
                  <th className="py-2.5 pr-4 font-semibold">Modelo</th>
                  <th className="py-2.5 pr-4 font-semibold">Emissão</th>
                  <th className="py-2.5 text-right font-semibold">Downloads</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {allExtracts.map((ext) => {
                  const isSel = selectedExtractIds.includes(ext.id);
                  return (
                    <tr key={ext.id} className="hover:bg-slate-50">
                      <td className="py-2.5 pr-3">
                        <input
                          type="checkbox"
                          checked={isSel}
                          onChange={() =>
                            setSelectedExtractIds((prev) =>
                              prev.includes(ext.id)
                                ? prev.filter((x) => x !== ext.id)
                                : [...prev, ext.id]
                            )
                          }
                          className="rounded border-slate-300"
                        />
                      </td>
                      <td className="py-2.5 pr-4 font-medium text-[#0F1F18]">
                        {ext.militarRank} {ext.militarName}
                      </td>
                      <td className="py-2.5 pr-4 font-mono tabular-nums text-slate-600">
                        {ext.militarRgPm}
                      </td>
                      <td className="py-2.5 pr-4 text-slate-700">
                        v{ext.version || 1} ·{' '}
                        {ext.mode === 'sem_alteracoes' ? 'Sem Alterações' : 'Com Alterações'}
                      </td>
                      <td className="py-2.5 pr-4 text-slate-500 tabular-nums">
                        {new Date(ext.createdAt).toLocaleString('pt-BR')} · {ext.generatedBy}
                      </td>
                      <td className="py-2.5 text-right space-x-2 whitespace-nowrap">
                        <button
                          onClick={() =>
                            apiDownload(
                              `/api/extracts/${ext.id}/download/pdf`,
                              `Extrato_${ext.militarRgPm}_v${ext.version || 1}.pdf`
                            )
                          }
                          className="px-2.5 py-1 rounded border border-slate-300 hover:bg-slate-100 font-medium inline-flex items-center gap-1 cursor-pointer"
                        >
                          <Download className="w-3 h-3" /> PDF
                        </button>
                        <button
                          onClick={() =>
                            apiDownload(
                              `/api/extracts/${ext.id}/download/docx`,
                              `Extrato_${ext.militarRgPm}_v${ext.version || 1}.docx`
                            )
                          }
                          className="px-2.5 py-1 rounded border border-slate-300 hover:bg-slate-100 font-medium inline-flex items-center gap-1 cursor-pointer"
                        >
                          <Download className="w-3 h-3" /> DOCX
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
