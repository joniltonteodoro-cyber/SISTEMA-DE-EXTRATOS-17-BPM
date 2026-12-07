import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  ExternalLink,
  RefreshCw,
  Search,
  Sparkles,
  UserCheck,
  XCircle,
} from 'lucide-react';
import { apiDownload, apiJson } from '../lib/api';
import type { ImportedDocument, Militar, UserRole } from '../types/pmmt';

interface ConferenceDoc extends ImportedDocument {
  militarName?: string | null;
  militarRgPm?: string | null;
  militarRank?: string | null;
}

interface ConferenceViewProps {
  militares: Militar[];
  userRole: UserRole;
  onOpenMilitar: (id: string) => void;
  onDataChanged: () => void;
}

export function ConferenceView({
  militares,
  userRole,
  onOpenMilitar,
  onDataChanged,
}: ConferenceViewProps) {
  const canEdit = userRole === 'administrador' || userRole === 'operador';
  const [docs, setDocs] = useState<ConferenceDoc[]>([]);
  const [filter, setFilter] = useState<'pendente_conferencia' | 'conferido' | 'todos'>(
    'pendente_conferencia'
  );
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [feedback, setFeedback] = useState('');

  // Per-doc selected militar for re-binding & OCR text toggle
  const [selectedMilMap, setSelectedMilMap] = useState<Record<string, string>>({});
  const [expandedTextId, setExpandedTextId] = useState<string | null>(null);
  const [reprocessingId, setReprocessingId] = useState<string | null>(null);

  const loadDocs = async () => {
    setLoading(true);
    setError('');
    try {
      const qs = filter === 'todos' ? '' : `?reviewStatus=${filter}`;
      const data = await apiJson<{ documents: ConferenceDoc[] }>(`/api/documents${qs}`);
      setDocs(data.documents);
      const map: Record<string, string> = {};
      for (const d of data.documents) {
        map[d.id] = d.militarId || '';
      }
      setSelectedMilMap(map);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao carregar documentos.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadDocs();
  }, [filter]);

  const handleUpdateDoc = async (
    docId: string,
    payload: {
      militarId?: string | null;
      reviewStatus?: 'pendente_conferencia' | 'conferido' | 'rejeitado';
      applyDetectedToMilitar?: boolean;
    }
  ) => {
    setError('');
    setFeedback('');
    try {
      await apiJson(`/api/documents/${docId}`, {
        method: 'PATCH',
        body: JSON.stringify(payload),
      });
      setFeedback('Conferência atualizada com registro no histórico.');
      await loadDocs();
      onDataChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao atualizar conferência.');
    }
  };

  const handleReprocessDoc = async (doc: ConferenceDoc) => {
    setReprocessingId(doc.id);
    setError('');
    setFeedback('');
    try {
      const targetId = selectedMilMap[doc.id] || doc.militarId || undefined;
      const data = await apiJson<{
        recordsCreated: number;
        updatedFields: string[];
        militarAutoCreated: boolean;
      }>(`/api/documents/${doc.id}/reprocess`, {
        method: 'POST',
        body: JSON.stringify({
          militarId: targetId,
          documentType: doc.documentType || 'folha_alteracao',
          autoCreateMilitar: !targetId,
          autoFillMilitar: true,
          overwriteExistingFields: true,
        }),
      });
      const extras = [
        `+${data.recordsCreated} registro(s)`,
        data.militarAutoCreated ? 'cadastro criado automaticamente' : null,
        data.updatedFields?.length ? `campos preenchidos: ${data.updatedFields.join(', ')}` : null,
      ]
        .filter(Boolean)
        .join(' · ');
      setFeedback(`Leitura por IA concluída para "${doc.originalFilename}": ${extras}.`);
      await loadDocs();
      onDataChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao reprocessar documento com IA.');
    } finally {
      setReprocessingId(null);
    }
  };

  const filteredDocs = docs.filter((d) => {
    if (!search.trim()) return true;
    const q = search.toLowerCase();
    return (
      d.originalFilename.toLowerCase().includes(q) ||
      (d.detectedName || '').toLowerCase().includes(q) ||
      (d.detectedRgPm || '').toLowerCase().includes(q) ||
      (d.militarName || '').toLowerCase().includes(q) ||
      (d.militarRgPm || '').toLowerCase().includes(q)
    );
  });

  return (
    <div className="space-y-6">
      <div className="pb-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-[#0F1F18]">
            Conferência e Validação de Documentos
          </h1>
          <p className="text-sm text-slate-600 mt-1">
            Valide a identidade do militar, verifique divergências cadastrais e aprove as Folhas de Alterações antes da emissão definitiva.
          </p>
        </div>

        <div className="flex items-center gap-1 p-1 bg-slate-200/70 rounded-lg">
          {(
            [
              { id: 'pendente_conferencia', label: 'Pendentes' },
              { id: 'conferido', label: 'Conferidos' },
              { id: 'todos', label: 'Todos' },
            ] as const
          ).map((t) => (
            <button
              key={t.id}
              onClick={() => setFilter(t.id)}
              className={`px-3 py-1.5 text-xs font-semibold rounded-md cursor-pointer ${
                filter === t.id ? 'bg-white text-[#0F291E] shadow-xs' : 'text-slate-600'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>
      </div>

      {error && (
        <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-red-800 text-sm">
          {error}
        </div>
      )}
      {feedback && (
        <div className="p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-900 text-sm">
          {feedback}
        </div>
      )}

      <div className="relative max-w-md">
        <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
        <input
          type="text"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Buscar por arquivo, nome ou RG PM..."
          className="w-full pl-9 pr-3 py-2 text-xs border border-slate-300 rounded-lg bg-white"
        />
      </div>

      {loading ? (
        <p className="text-sm text-slate-500">Carregando documentos para conferência...</p>
      ) : filteredDocs.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-lg p-10 text-center">
          <p className="text-sm font-medium text-slate-700">
            Nenhum documento encontrado nesta fila.
          </p>
        </div>
      ) : (
        <div className="space-y-4">
          {filteredDocs.map((doc) => (
            <div
              key={doc.id}
              className="bg-white border border-slate-200 rounded-lg p-5 space-y-4"
            >
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="text-sm font-bold text-[#0F1F18]">{doc.originalFilename}</h3>
                    <span className="px-2 py-0.5 text-[10px] font-semibold rounded border border-slate-200 bg-slate-50 text-slate-700">
                      {doc.documentType === 'extrato_base'
                        ? 'Extrato Antigo (Base)'
                        : doc.documentType === 'nova_publicacao'
                          ? 'Nova Publicação (Incremental)'
                          : 'Folha de Alterações'}
                    </span>
                  </div>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Importado em {new Date(doc.createdAt).toLocaleString('pt-BR')} por {doc.uploadedBy}
                    {' · '}
                    Status:{' '}
                    <span className="font-semibold text-slate-700">
                      {doc.reviewStatus === 'conferido'
                        ? 'Conferido'
                        : doc.reviewStatus === 'rejeitado'
                          ? 'Rejeitado'
                          : 'Pendente de conferência'}
                    </span>
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {canEdit && (
                    <button
                      onClick={() => handleReprocessDoc(doc)}
                      disabled={reprocessingId === doc.id}
                      className="px-3 py-1.5 text-xs font-semibold border border-[#0F291E] bg-[#F1F5F3] text-[#0F291E] rounded-lg hover:bg-[#E4ECE8] inline-flex items-center gap-1.5 disabled:opacity-50 cursor-pointer"
                    >
                      {reprocessingId === doc.id ? (
                        <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <Sparkles className="w-3.5 h-3.5 text-[#B48A1E]" />
                      )}
                      {reprocessingId === doc.id
                        ? 'IA Lendo...'
                        : 'Ler com IA e Preencher'}
                    </button>
                  )}
                  <button
                    onClick={() => apiDownload(`/api/documents/${doc.id}/file`, doc.originalFilename)}
                    className="px-3 py-1.5 text-xs font-medium border border-slate-300 rounded-lg hover:bg-slate-50 inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5" /> Baixar Original
                  </button>
                  {doc.militarId && (
                    <button
                      onClick={() => onOpenMilitar(doc.militarId!)}
                      className="px-3 py-1.5 text-xs font-semibold border border-[#0F291E] text-[#0F291E] rounded-lg hover:bg-[#F1F5F3] inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      <ExternalLink className="w-3.5 h-3.5" /> Abrir Ficha e Registros
                    </button>
                  )}
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs bg-[#F8FAF9] border border-slate-200 rounded-lg p-4">
                <div>
                  <p className="font-semibold text-slate-700 mb-1.5">
                    Identificação Lida pela IA / OCR
                  </p>
                  <p>
                    Nome: <strong>{doc.detectedName || 'Não identificado'}</strong>
                  </p>
                  <p>
                    RG PM: <strong className="font-mono">{doc.detectedRgPm || 'Não identificado'}</strong>
                  </p>
                  <p>Posto/Graduação: {doc.detectedRank || '—'}</p>
                  <p>Data de Inclusão: {doc.detectedInclusionDate || '—'}</p>
                  <p>BCG / BGE de Inclusão: {doc.detectedBulletin || '—'}</p>
                  <p>UPM: {doc.detectedUpm || '—'}</p>
                  <p>Comportamento: {doc.detectedBehavior || '—'}</p>
                  {doc.yearsWithNoAlterations?.length > 0 && (
                    <p className="mt-1 text-slate-600">
                      Anos sem alterações: {doc.yearsWithNoAlterations.join(', ')}
                    </p>
                  )}
                </div>

                <div className="space-y-2">
                  <p className="font-semibold text-slate-700">Vínculo no Sistema</p>
                  {doc.militarName ? (
                    <p className="text-[#0F291E] font-medium">
                      Vinculado a: {doc.militarRank} {doc.militarName} (RG PM {doc.militarRgPm})
                    </p>
                  ) : (
                    <p className="text-amber-700 font-medium">
                      Nenhum militar vinculado automaticamente. Selecione abaixo:
                    </p>
                  )}

                  {canEdit && (
                    <div className="flex flex-wrap items-center gap-2 pt-1">
                      <select
                        value={selectedMilMap[doc.id] || ''}
                        onChange={(e) =>
                          setSelectedMilMap({ ...selectedMilMap, [doc.id]: e.target.value })
                        }
                        className="flex-1 min-w-[200px] px-2.5 py-1.5 border border-slate-300 rounded-lg bg-white text-xs"
                      >
                        <option value="">Selecionar militar...</option>
                        {militares.map((m) => (
                          <option key={m.id} value={m.id}>
                            {m.rank} {m.fullName} (RG PM {m.rgPm})
                          </option>
                        ))}
                      </select>
                      <button
                        onClick={() =>
                          handleUpdateDoc(doc.id, {
                            militarId: selectedMilMap[doc.id] || null,
                          })
                        }
                        className="px-3 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 font-semibold inline-flex items-center gap-1 cursor-pointer"
                      >
                        <UserCheck className="w-3.5 h-3.5" /> Vincular
                      </button>
                    </div>
                  )}
                </div>
              </div>

              {doc.discrepancies && doc.discrepancies.length > 0 && (
                <div className="p-3 bg-amber-50 border border-amber-200 rounded-lg text-xs text-amber-900 space-y-1.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="font-semibold inline-flex items-center gap-1.5">
                      <AlertTriangle className="w-4 h-4 text-amber-600" />
                      Divergências detectadas entre Cadastro e Documento Importado:
                    </p>
                    {canEdit && doc.militarId && (
                      <button
                        onClick={() =>
                          handleUpdateDoc(doc.id, { applyDetectedToMilitar: true })
                        }
                        className="px-2.5 py-1 rounded bg-amber-700 text-white font-semibold hover:bg-amber-800 cursor-pointer"
                      >
                        Atualizar Cadastro com Dados do Documento
                      </button>
                    )}
                  </div>
                  {doc.discrepancies.map((disc, i) => (
                    <p key={i}>
                      {disc.label}: Cadastro ({disc.cadastroValue}) · Documento ({disc.documentValue})
                    </p>
                  ))}
                </div>
              )}

              {doc.aiNotes && (
                <p className="text-xs text-slate-600">
                  <strong>Notas da leitura:</strong> {doc.aiNotes}
                </p>
              )}

              {doc.extractedText && (
                <div>
                  <button
                    type="button"
                    onClick={() =>
                      setExpandedTextId(expandedTextId === doc.id ? null : doc.id)
                    }
                    className="text-xs font-semibold text-[#0F291E] hover:underline cursor-pointer"
                  >
                    {expandedTextId === doc.id
                      ? 'Ocultar Texto Integral Extraído (OCR)'
                      : 'Visualizar Texto Integral Extraído (OCR)'}
                  </button>
                  {expandedTextId === doc.id && (
                    <pre className="mt-2 p-3 bg-slate-50 border border-slate-200 rounded-lg text-[11px] text-slate-800 whitespace-pre-wrap max-h-64 overflow-y-auto font-sans leading-relaxed">
                      {doc.extractedText}
                    </pre>
                  )}
                </div>
              )}

              {canEdit && doc.reviewStatus !== 'conferido' && (
                <div className="pt-2 border-t border-slate-100 flex flex-wrap justify-end gap-2">
                  <button
                    onClick={() => handleUpdateDoc(doc.id, { reviewStatus: 'rejeitado' })}
                    className="px-3 py-1.5 text-xs font-medium rounded-lg border border-red-200 text-red-700 hover:bg-red-50 inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <XCircle className="w-3.5 h-3.5" /> Rejeitar Documento
                  </button>
                  <button
                    onClick={() =>
                      handleUpdateDoc(doc.id, {
                        militarId: selectedMilMap[doc.id] || doc.militarId,
                        reviewStatus: 'conferido',
                      })
                    }
                    disabled={!selectedMilMap[doc.id] && !doc.militarId}
                    className="px-4 py-1.5 text-xs font-semibold rounded-lg bg-[#0F291E] hover:bg-[#16422F] text-white disabled:opacity-50 inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <CheckCircle2 className="w-3.5 h-3.5 text-[#D4AF37]" /> Confirmar Conferência
                  </button>
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
