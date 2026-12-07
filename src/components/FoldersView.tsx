import React, { useMemo, useState } from 'react';
import {
  Archive,
  ChevronRight,
  Edit2,
  Folder as FolderIcon,
  FolderPlus,
  MoveRight,
  Users,
} from 'lucide-react';
import { apiJson } from '../lib/api';
import type { Folder, Militar, UserRole } from '../types/pmmt';

export interface FolderWithCount extends Folder {
  militarCount?: number;
}

interface FoldersViewProps {
  folders: FolderWithCount[];
  militares: Militar[];
  userRole: UserRole;
  onOpenMilitar: (id: string) => void;
  onDataChanged: () => void;
}

export function FoldersView({
  folders,
  militares,
  userRole,
  onOpenMilitar,
  onDataChanged,
}: FoldersViewProps) {
  const canEdit = userRole === 'administrador' || userRole === 'operador';
  const [selectedFolderId, setSelectedFolderId] = useState<string | null>(null);
  const [showArchivedFolders, setShowArchivedFolders] = useState(false);

  const [newName, setNewName] = useState('');
  const [newParentId, setNewParentId] = useState<string>('');
  const [creating, setCreating] = useState(false);

  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameValue, setRenameValue] = useState('');
  const [moveTargetFolderMap, setMoveTargetFolderMap] = useState<Record<string, string>>({});
  const [error, setError] = useState('');
  const [feedback, setFeedback] = useState('');

  const visibleFolders = useMemo(
    () => folders.filter((f) => (showArchivedFolders ? true : !f.archived)),
    [folders, showArchivedFolders]
  );

  const childrenMap = useMemo(() => {
    const map = new Map<string | null, FolderWithCount[]>();
    for (const f of visibleFolders) {
      const key = f.parentId ?? null;
      const arr = map.get(key) || [];
      arr.push(f);
      map.set(key, arr);
    }
    return map;
  }, [visibleFolders]);

  const handleCreateFolder = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newName.trim()) return;
    setCreating(true);
    setError('');
    setFeedback('');
    try {
      await apiJson('/api/folders', {
        method: 'POST',
        body: JSON.stringify({
          name: newName.trim(),
          parentId: newParentId || null,
        }),
      });
      setNewName('');
      setFeedback('Pasta criada com sucesso.');
      onDataChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao criar pasta.');
    } finally {
      setCreating(false);
    }
  };

  const handleRenameFolder = async (id: string) => {
    if (!renameValue.trim()) return;
    setError('');
    try {
      await apiJson(`/api/folders/${id}`, {
        method: 'PATCH',
        body: JSON.stringify({ name: renameValue.trim() }),
      });
      setRenamingId(null);
      setFeedback('Pasta renomeada.');
      onDataChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao renomear pasta.');
    }
  };

  const handleArchiveFolder = async (folder: FolderWithCount) => {
    setError('');
    try {
      await apiJson(`/api/folders/${folder.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ archived: !folder.archived }),
      });
      setFeedback(folder.archived ? 'Pasta restaurada.' : 'Pasta arquivada.');
      onDataChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao arquivar pasta.');
    }
  };

  const handleMoveFolderParent = async (folderId: string, parentId: string | null) => {
    setError('');
    setFeedback('');
    try {
      await apiJson(`/api/folders/${folderId}`, {
        method: 'PATCH',
        body: JSON.stringify({ parentId }),
      });
      setFeedback('Pasta movida na estrutura hierárquica.');
      onDataChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao mover pasta.');
    }
  };

  const handleMoveMilitar = async (militarId: string, targetFolderId: string) => {
    setError('');
    setFeedback('');
    try {
      await apiJson(`/api/militares/${militarId}`, {
        method: 'PATCH',
        body: JSON.stringify({ folderId: targetFolderId || null }),
      });
      setFeedback('Militar movimentado entre pastas sem duplicação.');
      onDataChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao movimentar militar.');
    }
  };

  const renderTree = (parentId: string | null, depth: number) => {
    const items = childrenMap.get(parentId) || [];
    return items.map((f) => {
      const isSelected = selectedFolderId === f.id;
      const count = militares.filter((m) => !m.archived && m.folderId === f.id).length;

      return (
        <div key={f.id}>
          <div
            style={{ paddingLeft: `${depth * 18 + 12}px` }}
            className={`flex items-center justify-between gap-2 pr-3 py-2 text-xs rounded-lg transition-colors ${
              isSelected
                ? 'bg-[#0F291E] text-white'
                : 'hover:bg-slate-100 text-slate-800'
            }`}
          >
            <button
              onClick={() => setSelectedFolderId(f.id)}
              className="flex items-center gap-2 text-left flex-1 min-w-0 cursor-pointer"
            >
              <ChevronRight
                className={`w-3.5 h-3.5 shrink-0 ${isSelected ? 'text-[#D4AF37]' : 'text-slate-400'}`}
              />
              <FolderIcon
                className={`w-4 h-4 shrink-0 ${isSelected ? 'text-[#D4AF37]' : 'text-[#16422F]'}`}
              />
              {renamingId === f.id ? (
                <input
                  type="text"
                  value={renameValue}
                  onClick={(e) => e.stopPropagation()}
                  onChange={(e) => setRenameValue(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') handleRenameFolder(f.id);
                    if (e.key === 'Escape') setRenamingId(null);
                  }}
                  className="px-1.5 py-0.5 text-xs text-slate-900 bg-white rounded border border-slate-300"
                  autoFocus
                />
              ) : (
                <span className="font-medium truncate">
                  {f.name}
                  {f.archived ? ' (Arquivada)' : ''}
                </span>
              )}
            </button>

            <div className="flex items-center gap-1.5 shrink-0">
              <span
                className={`font-mono tabular-nums text-[11px] ${
                  isSelected ? 'text-slate-200' : 'text-slate-500'
                }`}
              >
                {count}
              </span>
              {canEdit && (
                <>
                  <button
                    onClick={() => {
                      setRenamingId(f.id);
                      setRenameValue(f.name);
                    }}
                    title="Renomear pasta"
                    className={`p-1 rounded cursor-pointer ${
                      isSelected ? 'hover:bg-white/10' : 'hover:bg-slate-200'
                    }`}
                  >
                    <Edit2 className="w-3 h-3" />
                  </button>
                  <button
                    onClick={() => handleArchiveFolder(f)}
                    title={f.archived ? 'Desarquivar pasta' : 'Arquivar pasta'}
                    className={`p-1 rounded cursor-pointer ${
                      isSelected ? 'hover:bg-white/10' : 'hover:bg-slate-200'
                    }`}
                  >
                    <Archive className="w-3 h-3" />
                  </button>
                </>
              )}
            </div>
          </div>

          {renderTree(f.id, depth + 1)}
        </div>
      );
    });
  };

  const selectedFolder = folders.find((f) => f.id === selectedFolderId);
  const folderMilitares = useMemo(() => {
    if (selectedFolderId === 'SEM_PASTA') {
      return militares.filter((m) => !m.archived && !m.folderId);
    }
    if (!selectedFolderId) return [];
    return militares.filter((m) => !m.archived && m.folderId === selectedFolderId);
  }, [militares, selectedFolderId]);

  return (
    <div className="space-y-6">
      <div className="pb-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-[#0F1F18]">
            Gerenciador de Pastas Administrativas
          </h1>
          <p className="text-sm text-slate-600 mt-1">
            Organize os militares por batalhão, pelotão, quadro ou situação. A movimentação altera o vínculo sem nunca duplicar o cadastro.
          </p>
        </div>

        <label className="inline-flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
          <input
            type="checkbox"
            checked={showArchivedFolders}
            onChange={(e) => setShowArchivedFolders(e.target.checked)}
            className="rounded border-slate-300"
          />
          Exibir pastas arquivadas
        </label>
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

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left: Tree & Create Folder */}
        <div className="lg:col-span-5 bg-white border border-slate-200 rounded-lg p-5 space-y-5">
          {canEdit && (
            <form onSubmit={handleCreateFolder} className="space-y-3 pb-4 border-b border-slate-200">
              <p className="text-xs font-semibold text-[#0F291E] flex items-center gap-1.5">
                <FolderPlus className="w-4 h-4 text-[#C59B27]" /> Criar Nova Pasta
              </p>
              <input
                type="text"
                required
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                placeholder="Nome da pasta (ex: 2º PELOTÃO)"
                className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg"
              />
              <div className="flex gap-2">
                <select
                  value={newParentId}
                  onChange={(e) => setNewParentId(e.target.value)}
                  className="flex-1 px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white"
                >
                  <option value="">Pasta Raiz</option>
                  {folders
                    .filter((f) => !f.archived)
                    .map((f) => (
                      <option key={f.id} value={f.id}>
                        Dentro de: {f.name}
                      </option>
                    ))}
                </select>
                <button
                  type="submit"
                  disabled={creating}
                  className="px-4 py-2 rounded-lg bg-[#0F291E] hover:bg-[#16422F] text-white text-xs font-semibold cursor-pointer"
                >
                  Criar
                </button>
              </div>
            </form>
          )}

          <div className="space-y-1">
            {renderTree(null, 0)}

            <button
              onClick={() => setSelectedFolderId('SEM_PASTA')}
              className={`w-full flex items-center justify-between px-3 py-2 text-xs rounded-lg mt-2 cursor-pointer ${
                selectedFolderId === 'SEM_PASTA'
                  ? 'bg-[#0F291E] text-white'
                  : 'hover:bg-slate-100 text-slate-700'
              }`}
            >
              <span className="inline-flex items-center gap-2 font-medium">
                <Users className="w-4 h-4" /> Militares sem pasta vinculada
              </span>
              <span className="font-mono tabular-nums text-[11px]">
                {militares.filter((m) => !m.archived && !m.folderId).length}
              </span>
            </button>
          </div>
        </div>

        {/* Right: Folder Contents */}
        <div className="lg:col-span-7 bg-white border border-slate-200 rounded-lg p-6">
          {!selectedFolderId ? (
            <div className="py-12 text-center">
              <FolderIcon className="w-10 h-10 text-slate-300 mx-auto mb-2" />
              <p className="text-sm font-medium text-slate-700">
                Selecione uma pasta à esquerda para visualizar e movimentar os militares.
              </p>
            </div>
          ) : (
            <div className="space-y-4">
              <div className="pb-3 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="text-base font-bold text-[#0F1F18]">
                    {selectedFolderId === 'SEM_PASTA'
                      ? 'Militares sem pasta vinculada'
                      : selectedFolder?.name}
                  </h2>
                  <p className="text-xs text-slate-500">
                    {folderMilitares.length} policial(is) nesta pasta
                  </p>
                </div>

                {canEdit && selectedFolder && (
                  <div className="flex items-center gap-2 text-xs">
                    <span className="text-slate-500">Mover pasta para:</span>
                    <select
                      value={selectedFolder.parentId || ''}
                      onChange={(e) =>
                        handleMoveFolderParent(selectedFolder.id, e.target.value || null)
                      }
                      className="px-2.5 py-1.5 border border-slate-300 rounded-lg bg-white text-xs"
                    >
                      <option value="">Pasta Raiz</option>
                      {folders
                        .filter((f) => !f.archived && f.id !== selectedFolder.id)
                        .map((f) => (
                          <option key={f.id} value={f.id}>
                            {f.name}
                          </option>
                        ))}
                    </select>
                  </div>
                )}
              </div>

              {folderMilitares.length === 0 ? (
                <p className="text-xs text-slate-500 py-6 text-center">
                  Nenhum militar alocado nesta pasta.
                </p>
              ) : (
                <div className="divide-y divide-slate-200">
                  {folderMilitares.map((m) => (
                    <div
                      key={m.id}
                      className="py-3 flex flex-wrap items-center justify-between gap-3 text-xs"
                    >
                      <div>
                        <button
                          onClick={() => onOpenMilitar(m.id)}
                          className="font-semibold text-[#0F291E] hover:underline text-left cursor-pointer"
                        >
                          {m.rank} {m.fullName}
                        </button>
                        <p className="text-slate-500 font-mono tabular-nums mt-0.5">
                          RG PM {m.rgPm} · {m.upm || 'UPM não informada'}
                        </p>
                      </div>

                      {canEdit && (
                        <div className="flex items-center gap-2">
                          <select
                            value={moveTargetFolderMap[m.id] ?? m.folderId ?? ''}
                            onChange={(e) =>
                              setMoveTargetFolderMap({
                                ...moveTargetFolderMap,
                                [m.id]: e.target.value,
                              })
                            }
                            className="px-2.5 py-1.5 border border-slate-300 rounded-lg bg-white text-xs max-w-[190px]"
                          >
                            <option value="">Sem pasta</option>
                            {folders
                              .filter((f) => !f.archived)
                              .map((f) => (
                                <option key={f.id} value={f.id}>
                                  {f.name}
                                </option>
                              ))}
                          </select>
                          <button
                            onClick={() =>
                              handleMoveMilitar(
                                m.id,
                                moveTargetFolderMap[m.id] ?? m.folderId ?? ''
                              )
                            }
                            className="px-2.5 py-1.5 rounded-lg border border-slate-300 hover:bg-slate-50 font-semibold inline-flex items-center gap-1 cursor-pointer"
                          >
                            <MoveRight className="w-3.5 h-3.5" /> Mover
                          </button>
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
