import React, { useEffect, useState } from 'react';
import {
  AlertCircle,
  Archive,
  CheckCircle2,
  Database,
  Download,
  FolderCheck,
  FolderOpen,
  FolderPlus,
  FolderSync,
  HardDrive,
  RefreshCw,
  RotateCcw,
  Save,
  Search,
  Trash2,
  Upload,
} from 'lucide-react';
import { apiDownload, apiFetchBlob, apiJson } from '../lib/api';
import {
  clearSavedPcFolder,
  ensureDirectoryReadWritePermission,
  getSavedPcFolder,
  savePcFolder,
  updateSavedPcFolderSync,
  type DirectoryPickerHandle,
  type SavedPcFolderMeta,
} from '../lib/pcFolderStore';
import type { Militar, UserRole } from '../types/pmmt';

interface RootFolderInfo {
  name: string;
  itemCount: number;
}

interface PcStorageSummary {
  dataDir: string;
  archiveRoot: string;
  customArchivePath?: string;
  isCustomArchivePath?: boolean;
  dbPath: string;
  totalMilitares: number;
  totalDocuments: number;
  totalExtracts: number;
  totalRecords: number;
  pendingDocs: number;
  totalFiles: number;
  totalBytes: number;
  rootFolders: RootFolderInfo[];
}

interface ManifestFile {
  relativePath: string;
  size: number;
  downloadUrl: string;
}

interface RgLookupResult {
  militar: Militar;
  folderName: string;
  subfolders: string[];
}

interface LocalStorageViewProps {
  userRole: UserRole;
  onDataChanged: () => void;
  onOpenMilitar: (militarId: string) => void;
}

const FOLDER_DESCRIPTIONS: Record<string, string> = {
  'CADASTRO DE MILITARES':
    'Pasta individual de cada policial com suas 6 subpastas (Dados, Folhas, Elogios, Punições, Outras e Extratos).',
  'FOLHAS DE ALTERAÇÕES ORIGINAIS':
    'Cópia preservada de todos os PDFs, DOCX e imagens originais importados.',
  'EXTRATOS GERADOS':
    'Todos os Extratos de Alterações emitidos em PDF e DOCX organizados por RG PM.',
  'DOCUMENTOS PENDENTES':
    'Folhas importadas aguardando conferência humana ou vinculação de RG PM.',
  'ARQUIVO ADMINISTRATIVO':
    'Índice geral em JSON e cópia completa de segurança do banco de dados.',
};

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function LocalStorageView({
  userRole,
  onDataChanged,
  onOpenMilitar,
}: LocalStorageViewProps) {
  const isAdmin = userRole === 'administrador';
  const canEdit = userRole === 'administrador' || userRole === 'operador';

  const [summary, setSummary] = useState<PcStorageSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [syncingServer, setSyncingServer] = useState(false);
  const [downloadingZip, setDownloadingZip] = useState(false);
  const [writingToPcFolder, setWritingToPcFolder] = useState(false);
  const [pcProgress, setPcProgress] = useState('');

  // Selected PC folder persisted in browser IndexedDB
  const [savedPcFolder, setSavedPcFolder] = useState<SavedPcFolderMeta | null>(null);

  // Server-side custom disk path (for local Windows/Linux execution)
  const [customPathInput, setCustomPathInput] = useState('');
  const [savingCustomPath, setSavingCustomPath] = useState(false);

  const [rgQuery, setRgQuery] = useState('');
  const [rgSearching, setRgSearching] = useState(false);
  const [rgResult, setRgResult] = useState<RgLookupResult | null>(null);

  const [error, setError] = useState('');
  const [feedback, setFeedback] = useState('');

  const loadSummary = async () => {
    setLoading(true);
    try {
      const data = await apiJson<{ summary: PcStorageSummary }>('/api/pc-storage/summary');
      setSummary(data.summary);
      setCustomPathInput(data.summary.customArchivePath || '');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao carregar resumo do armazenamento.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadSummary();
    getSavedPcFolder().then((meta) => {
      if (meta) setSavedPcFolder(meta);
    });
  }, []);

  const handleSyncServerTree = async () => {
    setSyncingServer(true);
    setError('');
    setFeedback('');
    try {
      const res = await apiJson<{ ok: boolean; summary: PcStorageSummary }>('/api/pc-storage/sync', {
        method: 'POST',
      });
      setSummary(res.summary);
      setFeedback('Estrutura local de pastas e arquivos JSON reorganizada com sucesso.');
      onDataChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Falha ao sincronizar estrutura local.');
    } finally {
      setSyncingServer(false);
    }
  };

  const handleSaveCustomArchivePath = async (targetPath: string) => {
    setSavingCustomPath(true);
    setError('');
    setFeedback('');
    try {
      const res = await apiJson<{ ok: boolean; summary: PcStorageSummary }>(
        '/api/pc-storage/archive-path',
        {
          method: 'POST',
          body: JSON.stringify({ customPath: targetPath.trim() }),
        }
      );
      setSummary(res.summary);
      setCustomPathInput(res.summary.customArchivePath || '');
      setFeedback(
        targetPath.trim()
          ? `Pasta de armazenamento definida e sincronizada em: ${res.summary.archiveRoot}`
          : `Pasta padrão restaurada em: ${res.summary.archiveRoot}`
      );
      onDataChanged();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Não foi possível configurar a pasta no computador.'
      );
    } finally {
      setSavingCustomPath(false);
    }
  };

  const handleDownloadFullZip = async () => {
    setDownloadingZip(true);
    setError('');
    setFeedback('');
    try {
      const dateStr = new Date().toISOString().slice(0, 10);
      await apiDownload('/api/pc-storage/export-zip', `GESTAO_ADMINISTRATIVA_PMMT_${dateStr}.zip`);
      setFeedback('Pacote completo de pastas e arquivos baixado para o computador.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao exportar arquivo ZIP.');
    } finally {
      setDownloadingZip(false);
    }
  };

  const writeManifestToDirectoryHandle = async (pickedDir: DirectoryPickerHandle) => {
    const manifest = await apiJson<{ rootFolderName: string; files: ManifestFile[] }>(
      '/api/pc-storage/manifest'
    );

    const folderNameUpper = (pickedDir.name || '').toUpperCase();
    const rootHandle =
      folderNameUpper.includes('GESTÃO') || folderNameUpper.includes('GESTAO')
        ? pickedDir
        : await pickedDir.getDirectoryHandle(manifest.rootFolderName, {
            create: true,
          });

    const dirCache = new Map<string, DirectoryPickerHandle>();
    dirCache.set('', rootHandle);

    const getSubdir = async (parts: string[]): Promise<DirectoryPickerHandle> => {
      let currentKey = '';
      let currentHandle = rootHandle;
      for (const part of parts) {
        const nextKey = currentKey ? `${currentKey}/${part}` : part;
        let cached = dirCache.get(nextKey);
        if (!cached) {
          cached = await currentHandle.getDirectoryHandle(part, { create: true });
          dirCache.set(nextKey, cached);
        }
        currentHandle = cached;
        currentKey = nextKey;
      }
      return currentHandle;
    };

    const total = manifest.files.length;
    for (let i = 0; i < total; i += 1) {
      const entry = manifest.files[i];
      setPcProgress(`Gravando arquivo ${i + 1} de ${total}...`);
      const segments = entry.relativePath.split('/').filter(Boolean);
      const filename = segments.pop();
      if (!filename) continue;

      const targetDir = await getSubdir(segments);
      const blob = await apiFetchBlob(entry.downloadUrl);
      const fileHandle = await targetDir.getFileHandle(filename, { create: true });
      const writable = await fileHandle.createWritable();
      await writable.write(blob);
      await writable.close();
    }

    const updatedMeta = await updateSavedPcFolderSync(total);
    if (updatedMeta) setSavedPcFolder(updatedMeta);

    return { total, targetFolderName: rootHandle.name || manifest.rootFolderName };
  };

  const handleSelectPcFolder = async (syncImmediately = true) => {
    setError('');
    setFeedback('');
    setPcProgress('');

    const win = window as unknown as {
      showDirectoryPicker?: (opts?: { mode?: 'read' | 'readwrite' }) => Promise<DirectoryPickerHandle>;
    };

    if (typeof win.showDirectoryPicker !== 'function') {
      setError(
        'Este navegador não suporta seleção visual direta de pastas. Informe o caminho da pasta abaixo (em instalação local) ou utilize "Baixar Pasta Completa (ZIP)".'
      );
      return;
    }

    setWritingToPcFolder(true);
    try {
      const pickedDir = await win.showDirectoryPicker({ mode: 'readwrite' });
      const saved = await savePcFolder(pickedDir);
      setSavedPcFolder(saved);

      if (syncImmediately) {
        const { total, targetFolderName } = await writeManifestToDirectoryHandle(pickedDir);
        setFeedback(
          `Pasta "${saved.folderName}" selecionada! ${total} arquivo(s) gravados em "${targetFolderName}".`
        );
      } else {
        setFeedback(`Pasta "${saved.folderName}" selecionada para armazenamento no PC.`);
      }
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        return;
      }
      const msg = err instanceof Error ? err.message : '';
      if (msg.toLowerCase().includes('cross origin') || msg.toLowerCase().includes('security')) {
        setError(
          'O seletor visual de pastas não pode ser aberto dentro de janela incorporada. Abra o sistema em uma nova aba do navegador no PC, informe o caminho da pasta abaixo ou clique em "Baixar Pasta Completa (ZIP)".'
        );
      } else {
        setError(
          msg ||
            'Não foi possível selecionar ou gravar na pasta escolhida. Use o caminho da pasta abaixo ou "Baixar Pasta Completa (ZIP)".'
        );
      }
    } finally {
      setPcProgress('');
      setWritingToPcFolder(false);
    }
  };

  const handleSyncSavedPcFolder = async () => {
    if (!savedPcFolder) {
      await handleSelectPcFolder(true);
      return;
    }

    setError('');
    setFeedback('');
    setPcProgress('');
    setWritingToPcFolder(true);

    try {
      const permitted = await ensureDirectoryReadWritePermission(savedPcFolder.handle, true);
      if (!permitted) {
        setError(
          `Permissão negada para gravar na pasta "${savedPcFolder.folderName}". Clique em "Alterar Pasta" para autorizar novamente.`
        );
        return;
      }
      const { total, targetFolderName } = await writeManifestToDirectoryHandle(
        savedPcFolder.handle
      );
      setFeedback(
        `Sincronização concluída na pasta "${savedPcFolder.folderName}"! ${total} arquivo(s) atualizados em "${targetFolderName}".`
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : '';
      setError(
        msg ||
          'A pasta vinculada não está mais acessível. Clique em "Alterar Pasta" para selecioná-la novamente.'
      );
    } finally {
      setPcProgress('');
      setWritingToPcFolder(false);
    }
  };

  const handleClearSavedPcFolder = async () => {
    await clearSavedPcFolder();
    setSavedPcFolder(null);
    setFeedback('Vínculo com a pasta do navegador removido.');
  };

  const handleRgSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!rgQuery.trim()) return;
    setRgSearching(true);
    setError('');
    setRgResult(null);
    try {
      const data = await apiJson<RgLookupResult>(
        `/api/pc-storage/militar-by-rg/${encodeURIComponent(rgQuery.trim())}`
      );
      setRgResult(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Militar não encontrado pelo RG PM.');
    } finally {
      setRgSearching(false);
    }
  };

  const handleRestoreBackup = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setError('');
    setFeedback('');
    try {
      const text = await file.text();
      const parsed = JSON.parse(text);
      await apiJson('/api/backup/restore', {
        method: 'POST',
        body: JSON.stringify(parsed),
      });
      setFeedback('Backup JSON restaurado e pastas locais atualizadas.');
      await loadSummary();
      onDataChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao restaurar arquivo de backup.');
    } finally {
      e.target.value = '';
    }
  };

  return (
    <div className="space-y-6">
      <div className="pb-4 border-b border-slate-200 flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-[#0F1F18]">
            Armazenamento Local no Computador (PC)
          </h1>
          <p className="text-sm text-slate-600 mt-1">
            Todos os cadastros, Folhas de Alterações originais, Extratos emitidos e backups ficam salvos localmente em banco de dados e pastas organizadas, sem dependência de nuvem.
          </p>
        </div>

        <span className="px-3 py-1.5 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-900 text-xs font-semibold inline-flex items-center gap-1.5">
          <CheckCircle2 className="w-4 h-4 text-emerald-700" />
          Modo Local Ativo
        </span>
      </div>

      {error && (
        <div className="p-3.5 rounded-lg bg-red-50 border border-red-200 text-red-800 text-xs flex items-start gap-2.5">
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-red-600" />
          <span>{error}</span>
        </div>
      )}

      {feedback && (
        <div className="p-3.5 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-900 text-xs flex items-start gap-2.5">
          <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-emerald-700" />
          <span>{feedback}</span>
        </div>
      )}

      {/* KPIs */}
      {loading || !summary ? (
        <p className="text-xs text-slate-500">Carregando dados do armazenamento local...</p>
      ) : (
        <>
          <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
            <div className="bg-white border border-slate-200 rounded-lg p-4">
              <p className="text-xs text-slate-500">Militares Organizados</p>
              <p className="text-2xl font-bold text-[#0F291E] tabular-nums mt-1">
                {summary.totalMilitares}
              </p>
            </div>
            <div className="bg-white border border-slate-200 rounded-lg p-4">
              <p className="text-xs text-slate-500">Folhas Originais</p>
              <p className="text-2xl font-bold text-[#0F1F18] tabular-nums mt-1">
                {summary.totalDocuments}
              </p>
            </div>
            <div className="bg-white border border-slate-200 rounded-lg p-4">
              <p className="text-xs text-slate-500">Extratos (PDF/DOCX)</p>
              <p className="text-2xl font-bold text-[#0F1F18] tabular-nums mt-1">
                {summary.totalExtracts}
              </p>
            </div>
            <div className="bg-white border border-slate-200 rounded-lg p-4">
              <p className="text-xs text-slate-500">Arquivos no Acervo</p>
              <p className="text-2xl font-bold text-[#0F1F18] tabular-nums mt-1">
                {summary.totalFiles}
              </p>
            </div>
            <div className="bg-white border border-slate-200 rounded-lg p-4">
              <p className="text-xs text-slate-500">Espaço Ocupado</p>
              <p className="text-2xl font-bold text-[#0F291E] tabular-nums mt-1">
                {formatBytes(summary.totalBytes)}
              </p>
            </div>
          </div>

          {/* Pasta Selecionada no Computador (Seletor Visual + Caminho Local) */}
          <div className="bg-white border border-slate-200 rounded-lg p-6 space-y-5">
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div className="space-y-1">
                <h2 className="text-base font-semibold text-[#0F1F18] flex items-center gap-2">
                  <HardDrive className="w-4 h-4 text-[#0F291E]" />
                  Pasta de Armazenamento no Computador (PC)
                </h2>
                <p className="text-xs text-slate-600">
                  Selecione uma pasta do seu computador para gravar e manter atualizados todos os arquivos, ou baixe a estrutura <strong>GESTÃO ADMINISTRATIVA – PMMT</strong> em arquivo compactado (.zip).
                </p>
              </div>
            </div>

            {/* Bloco 1: Seletor Visual de Pasta (Navegador + IndexedDB) */}
            <div className="p-4 rounded-lg border border-emerald-200 bg-[#F4F9F6] space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-start gap-2.5">
                  {savedPcFolder ? (
                    <FolderCheck className="w-5 h-5 text-emerald-700 shrink-0 mt-0.5" />
                  ) : (
                    <FolderPlus className="w-5 h-5 text-[#0F291E] shrink-0 mt-0.5" />
                  )}
                  <div>
                    <p className="text-xs font-bold text-[#0F1F18]">
                      {savedPcFolder
                        ? `Pasta selecionada no PC: ${savedPcFolder.folderName}`
                        : 'Nenhuma pasta do computador vinculada no navegador'}
                    </p>
                    <p className="text-[11px] text-slate-600 mt-0.5">
                      {savedPcFolder ? (
                        <>
                          Os arquivos são gravados em{' '}
                          <span className="font-mono font-semibold">
                            {savedPcFolder.folderName}/GESTÃO ADMINISTRATIVA – PMMT
                          </span>
                          {savedPcFolder.lastSyncAt && (
                            <>
                              {' '}
                              · Última sincronização em{' '}
                              {new Date(savedPcFolder.lastSyncAt).toLocaleString('pt-BR')} (
                              {savedPcFolder.lastSyncFilesCount ?? 0} arquivo(s))
                            </>
                          )}
                        </>
                      ) : (
                        'Clique em "Selecionar Pasta no Computador" para escolher onde os dossiês, PDFs, DOCX e backups serão salvos.'
                      )}
                    </p>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {savedPcFolder ? (
                    <>
                      <button
                        type="button"
                        onClick={handleSyncSavedPcFolder}
                        disabled={writingToPcFolder || downloadingZip}
                        className="px-3.5 py-2 rounded-lg bg-[#0F291E] hover:bg-[#16422F] text-white text-xs font-semibold inline-flex items-center gap-1.5 disabled:opacity-50 cursor-pointer"
                      >
                        <FolderSync className="w-3.5 h-3.5 text-[#D4AF37]" />
                        {writingToPcFolder
                          ? pcProgress || 'Sincronizando...'
                          : 'Sincronizar Agora na Pasta'}
                      </button>
                      <button
                        type="button"
                        onClick={() => handleSelectPcFolder(true)}
                        disabled={writingToPcFolder || downloadingZip}
                        className="px-3 py-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-[#0F1F18] text-xs font-semibold inline-flex items-center gap-1.5 disabled:opacity-50 cursor-pointer"
                      >
                        <FolderOpen className="w-3.5 h-3.5 text-[#C59B27]" />
                        Alterar Pasta
                      </button>
                      <button
                        type="button"
                        onClick={handleClearSavedPcFolder}
                        disabled={writingToPcFolder}
                        title="Desvincular pasta selecionada"
                        className="p-2 rounded-lg border border-slate-300 bg-white hover:bg-red-50 text-slate-600 hover:text-red-700 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </>
                  ) : (
                    <button
                      type="button"
                      onClick={() => handleSelectPcFolder(true)}
                      disabled={writingToPcFolder || downloadingZip}
                      className="px-4 py-2 rounded-lg bg-[#0F291E] hover:bg-[#16422F] text-white text-xs font-semibold inline-flex items-center gap-2 disabled:opacity-50 cursor-pointer"
                    >
                      <FolderPlus className="w-4 h-4 text-[#D4AF37]" />
                      {writingToPcFolder
                        ? pcProgress || 'Gravando na Pasta...'
                        : 'Selecionar Pasta no Computador'}
                    </button>
                  )}
                </div>
              </div>
            </div>

            {/* Bloco 2: Caminho de Pasta Fixa no Disco Local (Servidor) */}
            <div className="p-4 bg-[#F8FAF9] border border-slate-200 rounded-lg text-xs space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="space-y-1">
                  <p className="text-slate-600 flex flex-wrap items-center gap-2">
                    <strong className="text-[#0F1F18]">Pasta Automática no Servidor Local:</strong>
                    <span className="font-mono text-[#0F1F18] break-all">{summary.archiveRoot}</span>
                    <span className="px-2 py-0.5 rounded bg-white border border-slate-200 text-[10px] font-semibold text-slate-700">
                      {summary.isCustomArchivePath ? 'Pasta Personalizada' : 'Pasta Padrão'}
                    </span>
                  </p>
                  <p className="text-slate-600">
                    <strong className="text-[#0F1F18]">Banco de Dados SQLite:</strong>{' '}
                    <span className="font-mono break-all">{summary.dbPath}</span>
                  </p>
                </div>
              </div>

              {isAdmin && (
                <div className="pt-2 border-t border-slate-200 space-y-2">
                  <label className="block text-[11px] font-semibold text-slate-700">
                    Definir caminho fixo da pasta no disco (para gravação automática ao rodar no PC):
                  </label>
                  <div className="flex flex-wrap items-center gap-2">
                    <input
                      type="text"
                      value={customPathInput}
                      onChange={(e) => setCustomPathInput(e.target.value)}
                      placeholder="Ex: C:\PMMT\Arquivos ou /home/usuario/PMMT"
                      className="flex-1 min-w-[240px] px-3 py-1.5 bg-white border border-slate-300 rounded-lg font-mono text-xs"
                    />
                    <button
                      type="button"
                      onClick={() => handleSaveCustomArchivePath(customPathInput)}
                      disabled={savingCustomPath || !customPathInput.trim()}
                      className="px-3.5 py-1.5 rounded-lg bg-[#0F291E] hover:bg-[#16422F] text-white text-xs font-semibold inline-flex items-center gap-1.5 disabled:opacity-50 cursor-pointer"
                    >
                      <Save className="w-3.5 h-3.5 text-[#D4AF37]" />
                      {savingCustomPath ? 'Salvando...' : 'Salvar Pasta no Disco'}
                    </button>
                    {summary.isCustomArchivePath && (
                      <button
                        type="button"
                        onClick={() => handleSaveCustomArchivePath('')}
                        disabled={savingCustomPath}
                        className="px-3 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold inline-flex items-center gap-1.5 disabled:opacity-50 cursor-pointer"
                      >
                        <RotateCcw className="w-3.5 h-3.5" />
                        Restaurar Padrão
                      </button>
                    )}
                  </div>
                </div>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-3">
              <button
                onClick={handleDownloadFullZip}
                disabled={downloadingZip || writingToPcFolder}
                className="px-4 py-2.5 rounded-lg border border-[#0F291E] text-[#0F291E] hover:bg-[#F1F5F3] text-xs font-semibold inline-flex items-center gap-2 disabled:opacity-50 cursor-pointer"
              >
                <Archive className="w-4 h-4 text-[#C59B27]" />
                {downloadingZip ? 'Gerando ZIP...' : 'Baixar Pasta Completa (ZIP)'}
              </button>

              {canEdit && (
                <button
                  onClick={handleSyncServerTree}
                  disabled={syncingServer}
                  className="px-4 py-2.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold inline-flex items-center gap-2 disabled:opacity-50 cursor-pointer"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${syncingServer ? 'animate-spin' : ''}`} />
                  {syncingServer ? 'Atualizando...' : 'Atualizar Estrutura Local'}
                </button>
              )}
            </div>
          </div>

          {/* Estrutura das 5 Pastas Institucionais */}
          <div className="bg-white border border-slate-200 rounded-lg p-6 space-y-4">
            <h2 className="text-base font-semibold text-[#0F1F18] flex items-center gap-2">
              <FolderOpen className="w-4 h-4 text-[#0F291E]" />
              Estrutura Automática de Pastas (GESTÃO ADMINISTRATIVA – PMMT)
            </h2>

            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
              {summary.rootFolders.map((rf) => (
                <div
                  key={rf.name}
                  className="p-4 rounded-lg border border-slate-200 bg-[#F8FAF9] space-y-1.5"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-bold text-[#0F291E]">{rf.name}</span>
                    <span className="px-2 py-0.5 rounded bg-white border border-slate-200 font-mono text-[11px] font-semibold text-slate-700 tabular-nums">
                      {rf.itemCount} item(ns)
                    </span>
                  </div>
                  <p className="text-[11px] text-slate-600 leading-relaxed">
                    {FOLDER_DESCRIPTIONS[rf.name] || ''}
                  </p>
                </div>
              ))}
            </div>
          </div>

          {/* Consulta Individual de Dossiê por RG PM */}
          <div className="bg-white border border-slate-200 rounded-lg p-6 space-y-4">
            <h2 className="text-base font-semibold text-[#0F1F18] flex items-center gap-2">
              <Search className="w-4 h-4 text-[#0F291E]" />
              Consultar Pasta Individual por RG PM
            </h2>

            <form onSubmit={handleRgSearch} className="flex flex-wrap items-center gap-2 max-w-lg">
              <input
                type="text"
                value={rgQuery}
                onChange={(e) => setRgQuery(e.target.value)}
                placeholder="Digite o RG PM (ex: 887.412 ou 887412)..."
                className="flex-1 min-w-[220px] px-3 py-2 border border-slate-300 rounded-lg text-xs font-mono"
              />
              <button
                type="submit"
                disabled={rgSearching}
                className="px-4 py-2 rounded-lg bg-[#0F291E] hover:bg-[#16422F] text-white text-xs font-semibold cursor-pointer"
              >
                {rgSearching ? 'Buscando...' : 'Localizar Pasta'}
              </button>
            </form>

            {rgResult && (
              <div className="p-4 rounded-lg border border-slate-200 bg-[#F8FAF9] space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <p className="text-xs font-bold text-[#0F291E]">{rgResult.folderName}</p>
                    <p className="text-xs text-slate-600">
                      {rgResult.militar.rank} {rgResult.militar.fullName} · RG PM{' '}
                      <span className="font-mono">{rgResult.militar.rgPm}</span>
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      onClick={() =>
                        apiDownload(
                          `/api/pc-storage/militar/${rgResult.militar.id}/zip`,
                          `${rgResult.folderName}.zip`
                        )
                      }
                      className="px-3.5 py-2 rounded-lg bg-[#0F291E] hover:bg-[#16422F] text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      <Download className="w-3.5 h-3.5 text-[#D4AF37]" />
                      Baixar Dossiê (ZIP)
                    </button>
                    <button
                      onClick={() => onOpenMilitar(rgResult.militar.id)}
                      className="px-3.5 py-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-[#0F291E] text-xs font-semibold cursor-pointer"
                    >
                      Abrir Ficha Completa
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2 pt-1">
                  {rgResult.subfolders.map((sub) => (
                    <div
                      key={sub}
                      className="px-2.5 py-2 rounded bg-white border border-slate-200 text-[11px] font-medium text-slate-700 flex items-center gap-1.5"
                    >
                      <FolderOpen className="w-3.5 h-3.5 text-[#C59B27] shrink-0" />
                      <span className="truncate">{sub}</span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>

          {/* Cópia de Segurança JSON (Administrador) */}
          {isAdmin && (
            <div className="bg-white border border-slate-200 rounded-lg p-6 space-y-4">
              <h2 className="text-base font-semibold text-[#0F1F18] flex items-center gap-2">
                <Database className="w-4 h-4 text-[#0F291E]" />
                Cópia de Segurança do Banco Local (JSON)
              </h2>
              <p className="text-xs text-slate-600">
                Salve um arquivo único com todos os dados cadastrais para restauração rápida neste ou em outro computador.
              </p>
              <div className="flex flex-wrap items-center gap-3">
                <button
                  onClick={() =>
                    apiDownload(
                      '/api/backup/export',
                      `backup_pmmt_${new Date().toISOString().slice(0, 10)}.json`
                    )
                  }
                  className="px-4 py-2 rounded-lg bg-[#0F291E] hover:bg-[#16422F] text-white text-xs font-semibold inline-flex items-center gap-2 cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5 text-[#D4AF37]" />
                  Exportar Backup Completo (JSON)
                </button>

                <label className="px-4 py-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-800 inline-flex items-center gap-2 cursor-pointer">
                  <Upload className="w-3.5 h-3.5" />
                  Restaurar Backup (JSON)
                  <input
                    type="file"
                    accept=".json,application/json"
                    onChange={handleRestoreBackup}
                    className="hidden"
                  />
                </label>
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
}
