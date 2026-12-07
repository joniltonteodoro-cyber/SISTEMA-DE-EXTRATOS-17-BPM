import React, { useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  FileUp,
  Loader2,
  RefreshCw,
  Sparkles,
  UploadCloud,
} from 'lucide-react';
import { apiJson } from '../lib/api';
import { ALTERATION_CATEGORIES, MONTH_NAMES_PT, type Militar } from '../types/pmmt';

interface ImportViewProps {
  militares: Militar[];
  onImportComplete: () => void;
  onGoToConference: () => void;
  onOpenMilitar: (militarId: string) => void;
}

interface ParsedRecordPreview {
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
}

interface ImportResultItem {
  documentId: string;
  documentType?: 'extrato_base' | 'folha_alteracao' | 'nova_publicacao';
  filename: string;
  militarId: string | null;
  militarName?: string | null;
  militarRank?: string | null;
  militarRgPm?: string | null;
  militarAutoCreated?: boolean;
  updatedFields?: string[];
  recordsCreated: number;
  skippedDuplicates?: number;
  recordsBreakdown?: {
    elogios: number;
    punicoes: number;
    outras: number;
  };
  recordsPreview?: ParsedRecordPreview[];
  addedRecordsPreview?: ParsedRecordPreview[];
  yearsWithNoAlterations?: string[];
  detected?: {
    name: string;
    rgPm: string;
    rank: string;
    inclusionDate: string;
    bulletin: string;
    upm: string;
    behavior: string;
  };
  aiNotes?: string;
  rgDiverges?: boolean;
  reviewStatus: string;
  filedInPendentes?: boolean;
  aiError?: string;
}

export function ImportView({
  militares,
  onImportComplete,
  onGoToConference,
  onOpenMilitar,
}: ImportViewProps) {
  const [files, setFiles] = useState<File[]>([]);
  const [documentType, setDocumentType] = useState<
    'extrato_base' | 'nova_publicacao' | 'folha_alteracao'
  >('extrato_base');
  const [targetMilitarId, setTargetMilitarId] = useState<string>('');
  const [autoCreateMilitar, setAutoCreateMilitar] = useState<boolean>(true);
  const [autoFillMilitar, setAutoFillMilitar] = useState<boolean>(true);
  const [uploading, setUploading] = useState(false);
  const [reprocessingId, setReprocessingId] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [results, setResults] = useState<ImportResultItem[] | null>(null);

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const selected = Array.from(e.target.files || []);
    if (selected.length > 0) {
      setFiles((prev) => [...prev, ...selected]);
    }
  };

  const handleDrop = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    const dropped = Array.from(e.dataTransfer.files || []);
    if (dropped.length > 0) {
      setFiles((prev) => [...prev, ...dropped]);
    }
  };

  const removeFile = (index: number) => {
    setFiles((prev) => prev.filter((_, idx) => idx !== index));
  };

  const handleImport = async (e: React.FormEvent) => {
    e.preventDefault();
    if (files.length === 0) return;

    setUploading(true);
    setError('');
    setResults(null);

    try {
      const formData = new FormData();
      for (const f of files) {
        formData.append('files', f);
      }
      if (targetMilitarId) {
        formData.append('militarId', targetMilitarId);
      }
      formData.append('documentType', documentType);
      formData.append('autoCreateMilitar', String(autoCreateMilitar));
      formData.append('autoFillMilitar', String(autoFillMilitar));
      formData.append('overwriteExistingFields', String(autoFillMilitar));

      const data = await apiJson<{ results: ImportResultItem[] }>('/api/documents/import', {
        method: 'POST',
        body: formData,
      });

      setResults(data.results);
      setFiles([]);
      onImportComplete();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro durante a importação dos arquivos.');
    } finally {
      setUploading(false);
    }
  };

  const handleRetryWithAi = async (item: ImportResultItem, forceLink = false) => {
    setReprocessingId(item.documentId);
    setError('');
    try {
      const data = await apiJson<{
        documentId: string;
        documentType?: 'extrato_base' | 'folha_alteracao' | 'nova_publicacao';
        militarId: string | null;
        militarName?: string | null;
        militarRank?: string | null;
        militarRgPm?: string | null;
        militarAutoCreated: boolean;
        updatedFields: string[];
        recordsCreated: number;
        skippedDuplicates?: number;
        recordsBreakdown: { elogios: number; punicoes: number; outras: number };
        recordsPreview?: ParsedRecordPreview[];
        addedRecordsPreview?: ParsedRecordPreview[];
        yearsWithNoAlterations: string[];
        detected: ImportResultItem['detected'];
        rgDiverges?: boolean;
        aiNotes: string;
      }>(`/api/documents/${item.documentId}/reprocess`, {
        method: 'POST',
        body: JSON.stringify({
          militarId: targetMilitarId || item.militarId || undefined,
          documentType: item.documentType || documentType,
          autoCreateMilitar: forceLink ? false : autoCreateMilitar,
          autoFillMilitar,
          overwriteExistingFields: autoFillMilitar,
          forceLink,
        }),
      });

      setResults((prev) =>
        prev
          ? prev.map((r) =>
              r.documentId === item.documentId
                ? {
                    ...r,
                    documentType: data.documentType || r.documentType,
                    militarId: data.militarId,
                    militarName: data.militarName || data.detected?.name || r.militarName,
                    militarRank: data.militarRank || data.detected?.rank || r.militarRank,
                    militarRgPm: data.militarRgPm || data.detected?.rgPm || r.militarRgPm,
                    militarAutoCreated: data.militarAutoCreated,
                    updatedFields: data.updatedFields,
                    recordsCreated: data.recordsCreated,
                    skippedDuplicates: data.skippedDuplicates ?? 0,
                    recordsBreakdown: data.recordsBreakdown,
                    recordsPreview: data.recordsPreview,
                    addedRecordsPreview: data.addedRecordsPreview,
                    yearsWithNoAlterations: data.yearsWithNoAlterations,
                    detected: data.detected,
                    rgDiverges: forceLink ? false : data.rgDiverges,
                    aiNotes: data.aiNotes,
                    filedInPendentes: !data.militarId || Boolean(!forceLink && data.rgDiverges),
                    aiError: undefined,
                  }
                : r
            )
          : prev
      );
      onImportComplete();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao reprocessar documento com IA.');
    } finally {
      setReprocessingId(null);
    }
  };

  return (
    <div className="space-y-6">
      <div className="pb-4 border-b border-slate-200">
        <h1 className="text-2xl font-bold text-[#0F1F18]">
          Importação de Folhas de Alterações Individuais
        </h1>
        <p className="text-sm text-slate-600 mt-1">
          Envie PDFs, arquivos Word ou imagens. A IA lê integralmente o documento (com OCR),
          preenche automaticamente os dados do militar e lança todos os elogios e punições
          encontrados com a respectiva data e BCG/BGE na ficha.
        </p>
      </div>

      {error && (
        <div className="p-3.5 rounded-lg bg-red-50 border border-red-200 text-red-800 text-sm flex items-start gap-2.5">
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-red-600" />
          <span>{error}</span>
        </div>
      )}

      <form onSubmit={handleImport} className="bg-white border border-slate-200 rounded-lg p-6 space-y-5">
        <div>
          <label className="block text-xs font-semibold text-slate-700 mb-2">
            Finalidade do Documento Importado
          </label>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
            <button
              type="button"
              onClick={() => setDocumentType('extrato_base')}
              className={`text-left p-3.5 rounded-lg border transition-colors cursor-pointer ${
                documentType === 'extrato_base'
                  ? 'border-[#0F291E] bg-[#F1F5F3] ring-1 ring-[#0F291E]'
                  : 'border-slate-200 bg-white hover:bg-slate-50'
              }`}
            >
              <p className="font-bold text-[#0F1F18]">1. Extrato Antigo (Definir como Base)</p>
              <p className="text-slate-600 mt-1 leading-relaxed">
                Envie o PDF de um extrato antigo já emitido. A IA importa todo o histórico e define como a base verificada do militar.
              </p>
            </button>

            <button
              type="button"
              onClick={() => setDocumentType('nova_publicacao')}
              className={`text-left p-3.5 rounded-lg border transition-colors cursor-pointer ${
                documentType === 'nova_publicacao'
                  ? 'border-[#0F291E] bg-[#F1F5F3] ring-1 ring-[#0F291E]'
                  : 'border-slate-200 bg-white hover:bg-slate-50'
              }`}
            >
              <p className="font-bold text-[#0F1F18]">2. Nova Publicação (Atualizar Base)</p>
              <p className="text-slate-600 mt-1 leading-relaxed">
                Envie novos boletins ou folhas recentes. Adiciona apenas as novas publicações sem duplicar o que já consta na base.
              </p>
            </button>

            <button
              type="button"
              onClick={() => setDocumentType('folha_alteracao')}
              className={`text-left p-3.5 rounded-lg border transition-colors cursor-pointer ${
                documentType === 'folha_alteracao'
                  ? 'border-[#0F291E] bg-[#F1F5F3] ring-1 ring-[#0F291E]'
                  : 'border-slate-200 bg-white hover:bg-slate-50'
              }`}
            >
              <p className="font-bold text-[#0F1F18]">3. Folha de Alterações Completa</p>
              <p className="text-slate-600 mt-1 leading-relaxed">
                Importação tradicional de Folha de Alterações Individual completa para leitura integral e conferência.
              </p>
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1.5">
              Vincular manualmente a um militar (opcional)
            </label>
            <select
              value={targetMilitarId}
              onChange={(e) => setTargetMilitarId(e.target.value)}
              className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white"
            >
              <option value="">Identificar automaticamente pelo RG PM no documento</option>
              {militares.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.rank} {m.fullName} (RG PM {m.rgPm})
                </option>
              ))}
            </select>
          </div>

          <div className="space-y-2 pt-1">
            <label className="flex items-start gap-2 text-xs text-slate-700 cursor-pointer">
              <input
                type="checkbox"
                checked={autoFillMilitar}
                onChange={(e) => setAutoFillMilitar(e.target.checked)}
                className="rounded border-slate-300 mt-0.5"
              />
              <span>
                <strong>Preencher ficha automaticamente com a IA</strong> (dados funcionais,
                elogios e punições com data e BCG/BGE)
              </span>
            </label>

            <label className="flex items-start gap-2 text-xs text-slate-700 cursor-pointer">
              <input
                type="checkbox"
                checked={autoCreateMilitar}
                onChange={(e) => setAutoCreateMilitar(e.target.checked)}
                disabled={Boolean(targetMilitarId)}
                className="rounded border-slate-300 mt-0.5"
              />
              <span>
                Criar cadastro completo do militar automaticamente caso o RG PM ainda não exista
              </span>
            </label>
          </div>
        </div>

        <div
          onDragOver={(e) => e.preventDefault()}
          onDrop={handleDrop}
          className="border-2 border-dashed border-slate-300 rounded-lg p-8 text-center bg-[#F8FAF9] hover:border-[#16422F] transition-colors"
        >
          <UploadCloud className="w-10 h-10 text-[#0F291E] mx-auto mb-3" />
          <p className="text-sm font-semibold text-[#0F1F18]">
            Arraste e solte uma ou várias Folhas de Alterações aqui
          </p>
          <p className="text-xs text-slate-500 mt-1">
            Formatos aceitos: PDF, DOCX, DOC, JPG, PNG, WEBP e TXT (até 25 MB por arquivo)
          </p>
          <div className="mt-4 flex flex-wrap items-center justify-center gap-3">
            <label className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[#0F291E] hover:bg-[#16422F] text-white text-xs font-semibold cursor-pointer">
              <FileUp className="w-4 h-4 text-[#D4AF37]" />
              Selecionar Arquivos do Computador
              <input
                type="file"
                multiple
                accept=".pdf,.docx,.doc,.jpg,.jpeg,.png,.webp,.txt"
                onChange={handleFileChange}
                className="hidden"
              />
            </label>
          </div>
        </div>

        {files.length > 0 && (
          <div className="space-y-2">
            <p className="text-xs font-semibold text-slate-700">
              Arquivos na fila ({files.length}):
            </p>
            <div className="divide-y divide-slate-100 border border-slate-200 rounded-lg">
              {files.map((f, idx) => (
                <div
                  key={`${f.name}-${idx}`}
                  className="px-3.5 py-2.5 flex items-center justify-between text-xs"
                >
                  <div>
                    <span className="font-medium text-slate-800">{f.name}</span>
                    <span className="text-slate-500 ml-2 tabular-nums">
                      ({(f.size / 1024).toFixed(1)} KB)
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => removeFile(idx)}
                    className="text-red-600 hover:underline cursor-pointer"
                  >
                    Remover
                  </button>
                </div>
              ))}
            </div>
          </div>
        )}

        <div className="flex justify-end">
          <button
            type="submit"
            disabled={files.length === 0 || uploading}
            className="px-5 py-2.5 rounded-lg bg-[#0F291E] hover:bg-[#16422F] text-white text-xs font-semibold inline-flex items-center gap-2 disabled:opacity-50 cursor-pointer"
          >
            {uploading ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin text-[#D4AF37]" />
                IA lendo Folha de Alterações e preenchendo dados, elogios e punições...
              </>
            ) : (
              <>
                <Sparkles className="w-4 h-4 text-[#D4AF37]" />
                Ler com IA e Preencher Ficha do Militar
              </>
            )}
          </button>
        </div>
      </form>

      {results && (
        <div className="bg-white border border-slate-200 rounded-lg p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-base font-semibold text-[#0F1F18]">
              Resumo da Leitura e Preenchimento por IA
            </h2>
            <button
              onClick={onGoToConference}
              className="px-3.5 py-1.5 rounded-lg bg-[#0F291E] text-white text-xs font-semibold cursor-pointer"
            >
              Ir para Conferência Humana
            </button>
          </div>

          <div className="space-y-4">
            {results.map((r) => (
              <div
                key={r.documentId}
                className="p-4 rounded-lg border border-slate-200 bg-[#F8FAF9] space-y-3 text-xs"
              >
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="text-sm font-bold text-[#0F1F18]">{r.filename}</p>
                      <span className="px-2 py-0.5 text-[10px] font-semibold rounded border border-slate-300 bg-white text-slate-700">
                        {r.documentType === 'extrato_base'
                          ? 'Extrato Antigo (Base)'
                          : r.documentType === 'nova_publicacao'
                            ? 'Nova Publicação (Incremental)'
                            : 'Folha de Alterações'}
                      </span>
                    </div>
                    {r.aiError ? (
                      <p className="text-red-700 font-medium mt-1">
                        Erro na leitura automática: {r.aiError}
                      </p>
                    ) : (
                      <p className="text-slate-600 mt-0.5">
                        {r.documentType === 'nova_publicacao'
                          ? 'Novas publicações adicionadas à base: '
                          : 'Registros preenchidos na ficha: '}
                        <strong className="text-[#0F291E] tabular-nums">
                          +{r.recordsCreated}
                        </strong>
                        {r.recordsBreakdown && (
                          <span className="ml-1.5 text-slate-600">
                            ({r.recordsBreakdown.elogios} elogio(s) · {r.recordsBreakdown.punicoes}{' '}
                            punição(ões)/proc. · {r.recordsBreakdown.outras} outra(s))
                          </span>
                        )}
                        {r.skippedDuplicates ? (
                          <span className="ml-1.5 text-emerald-700 font-medium">
                            · {r.skippedDuplicates} já existente(s) na base preservado(s) sem duplicar
                          </span>
                        ) : null}
                      </p>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    {r.aiError && (
                      <button
                        type="button"
                        onClick={() => handleRetryWithAi(r, false)}
                        disabled={reprocessingId === r.documentId}
                        className="px-3 py-1.5 rounded border border-amber-300 bg-amber-50 hover:bg-amber-100 font-semibold text-amber-900 inline-flex items-center gap-1.5 cursor-pointer"
                      >
                        <RefreshCw
                          className={`w-3.5 h-3.5 ${
                            reprocessingId === r.documentId ? 'animate-spin' : ''
                          }`}
                        />
                        {reprocessingId === r.documentId
                          ? 'Reprocessando...'
                          : 'Tentar Ler Novamente'}
                      </button>
                    )}

                    {r.militarId ? (
                      <button
                        type="button"
                        onClick={() => onOpenMilitar(r.militarId!)}
                        className="px-3.5 py-1.5 rounded-lg bg-[#0F291E] hover:bg-[#16422F] text-white font-semibold cursor-pointer"
                      >
                        Abrir Ficha e Gerar Extrato
                      </button>
                    ) : (
                      <span className="inline-flex items-center gap-1 text-amber-700 font-medium">
                        <CheckCircle2 className="w-3.5 h-3.5" /> Salvo em Pendentes para vinculação
                      </span>
                    )}
                  </div>
                </div>

                {!r.aiError && r.detected && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5 bg-white border border-slate-200 rounded-lg p-3">
                    <div>
                      <span className="text-slate-500 block">Nome Lido</span>
                      <strong className="text-slate-900">{r.detected.name || '—'}</strong>
                    </div>
                    <div>
                      <span className="text-slate-500 block">Posto / Graduação</span>
                      <strong className="text-slate-900">{r.detected.rank || '—'}</strong>
                    </div>
                    <div>
                      <span className="text-slate-500 block">RG PM</span>
                      <strong className="text-slate-900 font-mono">{r.detected.rgPm || '—'}</strong>
                    </div>
                    <div>
                      <span className="text-slate-500 block">Comportamento</span>
                      <strong className="text-slate-900">{r.detected.behavior || '—'}</strong>
                    </div>
                    <div>
                      <span className="text-slate-500 block">Inclusão na PMMT</span>
                      <strong className="text-slate-900">{r.detected.inclusionDate || '—'}</strong>
                    </div>
                    <div>
                      <span className="text-slate-500 block">BCG / BGE de Inclusão</span>
                      <strong className="text-slate-900">{r.detected.bulletin || '—'}</strong>
                    </div>
                    <div>
                      <span className="text-slate-500 block">UPM</span>
                      <strong className="text-slate-900">{r.detected.upm || '—'}</strong>
                    </div>
                    <div>
                      <span className="text-slate-500 block">Anos Sem Alteração</span>
                      <strong className="text-slate-900">
                        {r.yearsWithNoAlterations && r.yearsWithNoAlterations.length > 0
                          ? r.yearsWithNoAlterations.join(', ')
                          : '—'}
                      </strong>
                    </div>
                  </div>
                )}

                {!r.aiError && (r.militarAutoCreated || (r.updatedFields && r.updatedFields.length > 0)) && (
                  <p className="text-emerald-800 bg-emerald-50 border border-emerald-200 rounded px-3 py-2 font-medium">
                    {r.militarAutoCreated
                      ? `Cadastro criado e preenchido automaticamente para ${r.militarRank || ''} ${r.militarName || ''} (RG PM ${r.militarRgPm || ''}).`
                      : `Dados preenchidos automaticamente na ficha: ${r.updatedFields?.join(', ')}.`}
                  </p>
                )}

                {!r.aiError && r.recordsPreview && r.recordsPreview.length > 0 && (
                  <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
                    <div className="px-3 py-2 bg-slate-50 border-b border-slate-200 font-semibold text-[#0F1F18]">
                      Elogios, Punições e Alterações Lidos ({r.recordsPreview.length}) — Data e BCG
                    </div>
                    <div className="overflow-x-auto">
                      <table className="w-full text-left border-collapse text-[11px]">
                        <thead>
                          <tr className="border-b border-slate-200 text-slate-600 bg-slate-50/60">
                            <th className="py-2 px-3 font-semibold">Categoria / Tipo</th>
                            <th className="py-2 px-3 font-semibold">Data</th>
                            <th className="py-2 px-3 font-semibold">BCG / BGE</th>
                            <th className="py-2 px-3 font-semibold">Descrição Integral</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {r.recordsPreview.map((rec, idx) => {
                            const catLabel =
                              ALTERATION_CATEGORIES.find((c) => c.id === rec.category)?.label ||
                              rec.category;
                            const dateDisplay =
                              rec.publicationDate ||
                              `${MONTH_NAMES_PT[(rec.month || 1) - 1]}/${rec.year}`;
                            const isPunicao = rec.category === 'punicao';
                            const isElogio = rec.category === 'elogio';
                            return (
                              <tr key={idx} className="align-top">
                                <td className="py-2 px-3 whitespace-nowrap font-semibold">
                                  <span
                                    className={
                                      isPunicao
                                        ? 'text-red-700'
                                        : isElogio
                                          ? 'text-emerald-800'
                                          : 'text-slate-800'
                                    }
                                  >
                                    {catLabel}
                                  </span>
                                  {rec.sanction ? (
                                    <span className="block text-[10px] font-normal text-red-700">
                                      Sanção: {rec.sanction}
                                    </span>
                                  ) : null}
                                </td>
                                <td className="py-2 px-3 whitespace-nowrap font-mono tabular-nums text-slate-800">
                                  {dateDisplay}
                                </td>
                                <td className="py-2 px-3 whitespace-nowrap font-medium text-slate-800">
                                  {rec.bulletinNumber || 'Não citado'}
                                </td>
                                <td className="py-2 px-3 text-slate-700 leading-relaxed max-w-lg">
                                  {rec.fullText.length > 220
                                    ? `${rec.fullText.slice(0, 220)}...`
                                    : rec.fullText}
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  </div>
                )}

                {r.filedInPendentes && !r.aiError && (
                  <div className="text-amber-900 bg-amber-50 border border-amber-200 rounded px-3 py-2 flex flex-wrap items-center justify-between gap-2">
                    <span>
                      {r.rgDiverges
                        ? `RG PM divergente: cadastro (${r.militarRgPm || '—'}) vs. documento (${r.detected?.rgPm || '—'}). Os registros ainda não foram lançados na ficha por segurança.`
                        : 'Documento encaminhado para conferência humana para vincular ao militar.'}
                    </span>
                    {r.rgDiverges && r.militarId && (
                      <button
                        type="button"
                        onClick={() => handleRetryWithAi(r, true)}
                        disabled={reprocessingId === r.documentId}
                        className="px-3 py-1 rounded bg-amber-700 hover:bg-amber-800 text-white font-semibold cursor-pointer"
                      >
                        {reprocessingId === r.documentId
                          ? 'Aplicando...'
                          : 'Aplicar Dados, Elogios e Punições neste Militar'}
                      </button>
                    )}
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
