import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  CalendarDays,
  CheckSquare,
  FileCheck,
  FileUp,
  FolderOpen,
  HardDrive,
  History,
  LayoutDashboard,
  LogOut,
  Menu,
  Plus,
  Search,
  Settings,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import { apiJson, setAuthToken } from './lib/api';
import { AuthGate, PmmtCrest } from './components/AuthGate';
import { MilitarFichaView } from './components/MilitarFichaView';
import { ImportView } from './components/ImportView';
import { ConferenceView } from './components/ConferenceView';
import { FoldersView, type FolderWithCount } from './components/FoldersView';
import { BatchExtractsView } from './components/BatchExtractsView';
import { SettingsAndUsersView } from './components/SettingsAndUsersView';
import { LocalStorageView } from './components/LocalStorageView';
import { VacationLpView } from './components/VacationLpView';
import {
  BEHAVIOR_CLASSIFICATIONS,
  FUNCTIONAL_STATUSES,
  PMMT_RANKS,
  type AuditLog,
  type AuthUser,
  type DashboardStats,
  type Militar,
  type SystemSettings,
} from './types/pmmt';

type NavSection =
  | 'dashboard'
  | 'militares'
  | 'importar'
  | 'conferencia'
  | 'pastas'
  | 'extratos'
  | 'ferias_lp'
  | 'armazenamento'
  | 'historico'
  | 'configuracoes';

interface EnrichedMilitar extends Militar {
  totalRecords: number;
  elogiosCount: number;
  punicoesCount: number;
  pendingReviewCount: number;
  documentsCount: number;
  extractsCount: number;
}

export default function App() {
  const [authChecking, setAuthChecking] = useState(true);
  const [needsSetup, setNeedsSetup] = useState(false);
  const [currentUser, setCurrentUser] = useState<AuthUser | null>(null);

  const [section, setSection] = useState<NavSection>('dashboard');
  const [selectedMilitarId, setSelectedMilitarId] = useState<string | null>(null);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const [stats, setStats] = useState<DashboardStats>({
    totalMilitares: 0,
    totalDocuments: 0,
    totalExtracts: 0,
    militaresSemAlteracoes: 0,
    militaresComElogios: 0,
    militaresComPunicoes: 0,
    documentosPendentes: 0,
  });
  const [recentLogs, setRecentLogs] = useState<AuditLog[]>([]);
  const [militares, setMilitares] = useState<EnrichedMilitar[]>([]);
  const [folders, setFolders] = useState<FolderWithCount[]>([]);
  const [settings, setSettings] = useState<SystemSettings | null>(null);
  const [allLogs, setAllLogs] = useState<AuditLog[]>([]);

  // Militares search/filter & new modal
  const [milSearch, setMilSearch] = useState('');
  const [milRankFilter, setMilRankFilter] = useState('');
  const [milFolderFilter, setMilFolderFilter] = useState('');
  const [milStatusFilter, setMilStatusFilter] = useState('');
  const [showArchivedMil, setShowArchivedMil] = useState(false);
  const [showNewMilitarModal, setShowNewMilitarModal] = useState(false);
  const [newMil, setNewMil] = useState({
    fullName: '',
    rank: 'Sd PM',
    rgPm: '',
    matricula: '',
    inclusionDate: '',
    inclusionBulletin: '',
    upm: '17º BPM / NPM Salto do Céu',
    behavior: 'Bom',
    functionalStatus: 'Ativo',
    folderId: '',
    notes: '',
  });
  const [milFormError, setMilFormError] = useState('');
  const [savingNewMil, setSavingNewMil] = useState(false);

  const [globalNotice, setGlobalNotice] = useState('');

  useEffect(() => {
    apiJson<{ needsSetup: boolean }>('/api/auth/status')
      .then((res) => setNeedsSetup(res.needsSetup))
      .catch(() => setNeedsSetup(false))
      .finally(() => setAuthChecking(false));
  }, []);

  const loadWorkspaceData = useCallback(async () => {
    if (!currentUser) return;
    try {
      const [dashRes, milRes, folderRes, setRes] = await Promise.all([
        apiJson<{ stats: DashboardStats; recentLogs: AuditLog[] }>('/api/dashboard'),
        apiJson<{ militares: EnrichedMilitar[] }>(
          `/api/militares?archived=${showArchivedMil ? '1' : '0'}`
        ),
        apiJson<{ folders: FolderWithCount[] }>('/api/folders'),
        apiJson<{ settings: SystemSettings }>('/api/settings'),
      ]);
      setStats(dashRes.stats);
      setRecentLogs(dashRes.recentLogs);
      setMilitares(milRes.militares);
      setFolders(folderRes.folders);
      setSettings(setRes.settings);
    } catch {
      // handled gracefully
    }
  }, [currentUser, showArchivedMil]);

  useEffect(() => {
    loadWorkspaceData();
  }, [loadWorkspaceData]);

  useEffect(() => {
    if (currentUser && section === 'historico') {
      apiJson<{ logs: AuditLog[] }>('/api/audit-logs')
        .then((res) => setAllLogs(res.logs))
        .catch(() => {});
    }
  }, [currentUser, section]);

  const handleLogout = () => {
    setAuthToken(null);
    setCurrentUser(null);
    setSelectedMilitarId(null);
    setSection('dashboard');
  };

  const handleCreateMilitar = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingNewMil(true);
    setMilFormError('');
    try {
      const res = await apiJson<{ militar: Militar }>('/api/militares', {
        method: 'POST',
        body: JSON.stringify({
          ...newMil,
          folderId: newMil.folderId || null,
        }),
      });
      setShowNewMilitarModal(false);
      setNewMil({
        fullName: '',
        rank: 'Sd PM',
        rgPm: '',
        matricula: '',
        inclusionDate: '',
        inclusionBulletin: '',
        upm: '17º BPM / NPM Salto do Céu',
        behavior: 'Bom',
        functionalStatus: 'Ativo',
        folderId: '',
        notes: '',
      });
      await loadWorkspaceData();
      setSelectedMilitarId(res.militar.id);
      setSection('militares');
    } catch (err) {
      setMilFormError(err instanceof Error ? err.message : 'Erro ao cadastrar militar.');
    } finally {
      setSavingNewMil(false);
    }
  };

  const filteredMilitares = useMemo(() => {
    return militares.filter((m) => {
      if (milRankFilter && m.rank !== milRankFilter) return false;
      if (milFolderFilter && m.folderId !== milFolderFilter) return false;
      if (milStatusFilter === 'sem_alteracoes' && m.totalRecords > 0) return false;
      if (milStatusFilter === 'com_elogios' && m.elogiosCount === 0) return false;
      if (milStatusFilter === 'com_punicoes' && m.punicoesCount === 0) return false;
      if (milSearch.trim()) {
        const q = milSearch.toLowerCase();
        const hay = `${m.fullName} ${m.rgPm} ${m.rank} ${m.upm}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [militares, milRankFilter, milFolderFilter, milStatusFilter, milSearch]);

  if (authChecking) {
    return (
      <div className="min-h-screen bg-[#0B1F17] flex items-center justify-center text-white text-sm">
        Iniciando SISTEMA DE GESTÃO ADMINISTRATIVA – PMMT...
      </div>
    );
  }

  if (!currentUser) {
    return (
      <AuthGate
        needsSetup={needsSetup}
        onAuthenticated={(user) => {
          setNeedsSetup(false);
          setCurrentUser(user);
        }}
      />
    );
  }

  const canEdit = currentUser.role === 'administrador' || currentUser.role === 'operador';

  const navItems: Array<{
    id: NavSection;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
    badge?: number;
    hidden?: boolean;
  }> = [
    { id: 'dashboard', label: 'Painel Principal', icon: LayoutDashboard },
    { id: 'militares', label: 'Militares', icon: Users },
    { id: 'importar', label: 'Importar Folhas', icon: FileUp, hidden: !canEdit },
    {
      id: 'conferencia',
      label: 'Conferência',
      icon: CheckSquare,
      badge: stats.documentosPendentes,
    },
    { id: 'pastas', label: 'Pastas', icon: FolderOpen },
    { id: 'extratos', label: 'Extratos e Lote', icon: FileCheck },
    { id: 'ferias_lp', label: 'Férias e Licença Prêmio', icon: CalendarDays },
    { id: 'armazenamento', label: 'Armazenamento no PC', icon: HardDrive },
    { id: 'historico', label: 'Histórico', icon: History },
    { id: 'configuracoes', label: 'Configurações', icon: Settings },
  ];

  const navigateTo = (next: NavSection) => {
    setSection(next);
    setSelectedMilitarId(null);
    setMobileMenuOpen(false);
  };

  const openMilitar = (id: string) => {
    setSelectedMilitarId(id);
    setSection('militares');
    setMobileMenuOpen(false);
  };

  const roleLabel =
    currentUser.role === 'administrador'
      ? 'Administrador'
      : currentUser.role === 'operador'
        ? 'Operador'
        : 'Consulta';

  const sectionLabelMap: Record<NavSection, string> = {
    dashboard: 'Painel Principal',
    militares: selectedMilitarId ? 'Militares / Ficha Individual' : 'Cadastro de Militares',
    importar: 'Importar Folhas de Alterações',
    conferencia: 'Conferência e Validação',
    pastas: 'Gerenciador de Pastas',
    extratos: 'Extratos de Alterações e Lote',
    ferias_lp: 'Extrato de Férias e Licença Prêmio',
    armazenamento: 'Armazenamento Local no Computador (PC)',
    historico: 'Histórico de Documentos e Operações',
    configuracoes: 'Configurações Institucionais e Usuários',
  };

  return (
    <div className="min-h-screen flex bg-[#F6F8F7] text-[#0F1F18]">
      {/* Mobile Sidebar Backdrop */}
      {mobileMenuOpen && (
        <div
          className="fixed inset-0 bg-black/50 z-30 lg:hidden"
          onClick={() => setMobileMenuOpen(false)}
        />
      )}

      {/* Sidebar */}
      <aside
        className={`no-print fixed lg:static inset-y-0 left-0 z-40 w-[264px] bg-[#0F291E] text-white flex flex-col shrink-0 transition-transform duration-200 ${
          mobileMenuOpen ? 'translate-x-0' : '-translate-x-full lg:translate-x-0'
        }`}
      >
        <div className="p-5 border-b border-white/10 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <PmmtCrest className="w-11 h-12 shrink-0" />
            <div className="min-w-0">
              <p className="text-[10px] font-semibold tracking-wider text-[#D4AF37] uppercase truncate">
                PMMT · 17º BPM
              </p>
              <p className="text-sm font-bold leading-tight truncate">
                Gestão Administrativa
              </p>
            </div>
          </div>
          <button
            onClick={() => setMobileMenuOpen(false)}
            className="lg:hidden p-1 text-slate-300 hover:text-white cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <nav className="flex-1 p-3 space-y-1 overflow-y-auto">
          {navItems
            .filter((item) => !item.hidden)
            .map((item) => {
              const Icon = item.icon;
              const isActive = section === item.id;
              return (
                <button
                  key={item.id}
                  onClick={() => navigateTo(item.id)}
                  className={`w-full flex items-center justify-between px-3.5 py-2.5 rounded-lg text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                    isActive
                      ? 'bg-white/15 text-white'
                      : 'text-slate-300 hover:bg-white/10 hover:text-white'
                  }`}
                >
                  <span className="flex items-center gap-3">
                    <Icon
                      className={`w-4 h-4 shrink-0 ${
                        isActive ? 'text-[#D4AF37]' : 'text-slate-400'
                      }`}
                    />
                    <span>{item.label}</span>
                  </span>
                  {item.badge !== undefined && item.badge > 0 && (
                    <span className="font-mono tabular-nums text-[11px] font-bold text-[#D4AF37]">
                      {item.badge}
                    </span>
                  )}
                </button>
              );
            })}
        </nav>

        <div className="p-4 border-t border-white/10 text-xs space-y-3">
          <div>
            <p className="font-semibold text-white truncate">
              {currentUser.rank} {currentUser.fullName}
            </p>
            <p className="text-slate-300 text-[11px]">
              Perfil: {roleLabel} · @{currentUser.username}
            </p>
          </div>
          <button
            onClick={handleLogout}
            className="w-full py-2 px-3 rounded-lg border border-white/20 hover:bg-white/10 text-slate-200 text-xs font-medium inline-flex items-center justify-center gap-2 cursor-pointer"
          >
            <LogOut className="w-3.5 h-3.5" /> Encerrar Sessão
          </button>
        </div>
      </aside>

      {/* Main Content */}
      <div className="flex-1 flex flex-col min-w-0">
        <header className="no-print h-14 bg-white border-b border-slate-200 px-4 sm:px-8 flex items-center justify-between gap-4 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <button
              onClick={() => setMobileMenuOpen(true)}
              className="lg:hidden p-2 -ml-2 rounded-lg text-slate-600 hover:bg-slate-100 cursor-pointer"
              aria-label="Abrir menu"
            >
              <Menu className="w-5 h-5" />
            </button>
            <p className="text-xs sm:text-sm font-medium text-slate-600 truncate">
              SISTEMA DE GESTÃO ADMINISTRATIVA – PMMT /{' '}
              <span className="font-semibold text-[#0F1F18]">
                {sectionLabelMap[section]}
              </span>
            </p>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              onClick={() => navigateTo('armazenamento')}
              className="px-3 py-2 rounded-lg border border-emerald-200 bg-emerald-50 hover:bg-emerald-100 text-emerald-900 text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
              title="Gerenciar pastas locais e exportar arquivos para o computador"
            >
              <HardDrive className="w-3.5 h-3.5 text-emerald-700" />
              <span className="hidden sm:inline">Armazenamento Local (PC)</span>
              <span className="sm:hidden">PC Local</span>
            </button>

            {canEdit && (
              <button
                onClick={() => {
                  setMilFormError('');
                  setShowNewMilitarModal(true);
                }}
                className="px-3.5 py-2 rounded-lg bg-[#0F291E] hover:bg-[#16422F] text-white text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <UserPlus className="w-3.5 h-3.5 text-[#D4AF37]" />
                Cadastrar Militar
              </button>
            )}
          </div>
        </header>

        <main className="flex-1 p-4 sm:p-8 max-w-[1320px] w-full mx-auto">
          {globalNotice && (
            <div className="no-print mb-5 p-3 rounded-lg bg-amber-50 border border-amber-200 text-amber-900 text-xs flex items-center justify-between gap-2">
              <span>{globalNotice}</span>
              <button
                onClick={() => setGlobalNotice('')}
                className="text-amber-700 hover:underline cursor-pointer"
              >
                Fechar
              </button>
            </div>
          )}

          {/* DASHBOARD */}
          {section === 'dashboard' && (
            <div className="space-y-8">
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div>
                  <h1 className="text-2xl font-bold text-[#0F1F18] text-balance">
                    Painel de Gestão Administrativa – PMMT
                  </h1>
                  <p className="text-sm text-slate-600 mt-1">
                    Visão consolidada de efetivo, Folhas de Alterações importadas, conferências pendentes e Extratos oficiais emitidos.
                  </p>
                </div>
                <div className="bg-white border border-slate-200 rounded-lg px-4 py-2.5 flex items-center gap-3 text-xs">
                  <HardDrive className="w-4 h-4 text-emerald-700" />
                  <div>
                    <p className="font-semibold text-[#0F1F18]">
                      Armazenamento Local no Computador
                    </p>
                    <p className="text-[11px] text-slate-500">
                      Banco SQLite e estrutura de pastas salvos localmente
                    </p>
                  </div>
                  <button
                    onClick={() => navigateTo('armazenamento')}
                    className="px-2.5 py-1 rounded border border-slate-300 font-semibold text-[#0F291E] hover:bg-slate-50 cursor-pointer"
                  >
                    Gerenciar PC
                  </button>
                </div>
              </div>

              {/* 7 Dashboard KPIs */}
              <div className="grid grid-cols-2 md:grid-cols-4 xl:grid-cols-7 gap-3">
                <div className="bg-white border border-slate-200 rounded-lg p-4">
                  <p className="text-xs text-slate-500">Policiais Cadastrados</p>
                  <p className="text-2xl font-bold text-[#0F291E] tabular-nums mt-1.5">
                    {stats.totalMilitares}
                  </p>
                </div>
                <div className="bg-white border border-slate-200 rounded-lg p-4">
                  <p className="text-xs text-slate-500">Folhas Importadas</p>
                  <p className="text-2xl font-bold text-[#0F1F18] tabular-nums mt-1.5">
                    {stats.totalDocuments}
                  </p>
                </div>
                <div className="bg-white border border-slate-200 rounded-lg p-4">
                  <p className="text-xs text-slate-500">Extratos Gerados</p>
                  <p className="text-2xl font-bold text-[#0F1F18] tabular-nums mt-1.5">
                    {stats.totalExtracts}
                  </p>
                </div>
                <div className="bg-white border border-slate-200 rounded-lg p-4">
                  <p className="text-xs text-slate-500">Sem Alterações</p>
                  <p className="text-2xl font-bold text-slate-800 tabular-nums mt-1.5">
                    {stats.militaresSemAlteracoes}
                  </p>
                </div>
                <div className="bg-white border border-slate-200 rounded-lg p-4">
                  <p className="text-xs text-slate-500">Com Elogios</p>
                  <p className="text-2xl font-bold text-emerald-800 tabular-nums mt-1.5">
                    {stats.militaresComElogios}
                  </p>
                </div>
                <div className="bg-white border border-slate-200 rounded-lg p-4">
                  <p className="text-xs text-slate-500">Com Punições</p>
                  <p className="text-2xl font-bold text-red-700 tabular-nums mt-1.5">
                    {stats.militaresComPunicoes}
                  </p>
                </div>
                <div className="bg-white border border-slate-200 rounded-lg p-4">
                  <p className="text-xs text-slate-500">Pendentes de Conferência</p>
                  <p
                    className={`text-2xl font-bold tabular-nums mt-1.5 ${
                      stats.documentosPendentes > 0 ? 'text-amber-600' : 'text-slate-800'
                    }`}
                  >
                    {stats.documentosPendentes}
                  </p>
                </div>
              </div>

              {/* 6 Atalhos Funcionais */}
              <div className="space-y-3">
                <h2 className="text-sm font-semibold text-slate-700">Acesso Rápido</h2>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                  {canEdit && (
                    <button
                      onClick={() => {
                        setMilFormError('');
                        setShowNewMilitarModal(true);
                      }}
                      className="p-4 bg-white border border-slate-200 rounded-lg hover:border-[#0F291E] text-left transition-colors flex items-start gap-3 cursor-pointer"
                    >
                      <UserPlus className="w-5 h-5 text-[#0F291E] shrink-0 mt-0.5" />
                      <div>
                        <p className="text-sm font-semibold text-[#0F1F18]">Cadastrar Militar</p>
                        <p className="text-xs text-slate-500 mt-0.5">
                          Criar ficha individual permanente com chave única RG PM.
                        </p>
                      </div>
                    </button>
                  )}

                  {canEdit && (
                    <button
                      onClick={() => navigateTo('importar')}
                      className="p-4 bg-white border border-slate-200 rounded-lg hover:border-[#0F291E] text-left transition-colors flex items-start gap-3 cursor-pointer"
                    >
                      <FileUp className="w-5 h-5 text-[#0F291E] shrink-0 mt-0.5" />
                      <div>
                        <p className="text-sm font-semibold text-[#0F1F18]">
                          Importar Folhas de Alterações
                        </p>
                        <p className="text-xs text-slate-500 mt-0.5">
                          Leitura inteligente e OCR de PDF, DOCX, DOC e imagens.
                        </p>
                      </div>
                    </button>
                  )}

                  <button
                    onClick={() => navigateTo('militares')}
                    className="p-4 bg-white border border-slate-200 rounded-lg hover:border-[#0F291E] text-left transition-colors flex items-start gap-3 cursor-pointer"
                  >
                    <Search className="w-5 h-5 text-[#0F291E] shrink-0 mt-0.5" />
                    <div>
                      <p className="text-sm font-semibold text-[#0F1F18]">Consultar Militares</p>
                      <p className="text-xs text-slate-500 mt-0.5">
                        Pesquisar por nome, RG PM, posto, graduação ou situação.
                      </p>
                    </div>
                  </button>

                  <button
                    onClick={() => navigateTo('extratos')}
                    className="p-4 bg-white border border-slate-200 rounded-lg hover:border-[#0F291E] text-left transition-colors flex items-start gap-3 cursor-pointer"
                  >
                    <FileCheck className="w-5 h-5 text-[#0F291E] shrink-0 mt-0.5" />
                    <div>
                      <p className="text-sm font-semibold text-[#0F1F18]">
                        Gerar Extratos de Alterações
                      </p>
                      <p className="text-xs text-slate-500 mt-0.5">
                        Emissão individual ou em lote nos formatos PDF e DOCX.
                      </p>
                    </div>
                  </button>

                  <button
                    onClick={() => navigateTo('pastas')}
                    className="p-4 bg-white border border-slate-200 rounded-lg hover:border-[#0F291E] text-left transition-colors flex items-start gap-3 cursor-pointer"
                  >
                    <FolderOpen className="w-5 h-5 text-[#0F291E] shrink-0 mt-0.5" />
                    <div>
                      <p className="text-sm font-semibold text-[#0F1F18]">Gerenciar Pastas</p>
                      <p className="text-xs text-slate-500 mt-0.5">
                        Estruturar pelotões, quadros e movimentar policiais sem duplicar.
                      </p>
                    </div>
                  </button>

                  <button
                    onClick={() => navigateTo('historico')}
                    className="p-4 bg-white border border-slate-200 rounded-lg hover:border-[#0F291E] text-left transition-colors flex items-start gap-3 cursor-pointer"
                  >
                    <History className="w-5 h-5 text-[#0F291E] shrink-0 mt-0.5" />
                    <div>
                      <p className="text-sm font-semibold text-[#0F1F18]">
                        Consultar Histórico de Documentos
                      </p>
                      <p className="text-xs text-slate-500 mt-0.5">
                        Auditoria completa de importações, edições manuais e emissões.
                      </p>
                    </div>
                  </button>
                </div>
              </div>

              {/* Atividade Recente */}
              <div className="bg-white border border-slate-200 rounded-lg p-6 space-y-4">
                <h2 className="text-base font-semibold text-[#0F1F18]">
                  Últimas Operações Registradas
                </h2>
                {recentLogs.length === 0 ? (
                  <p className="text-xs text-slate-500">Nenhuma atividade registrada ainda.</p>
                ) : (
                  <div className="divide-y divide-slate-100">
                    {recentLogs.map((log) => (
                      <div
                        key={log.id}
                        className="py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs"
                      >
                        <div>
                          <span className="font-medium text-[#0F1F18]">{log.details}</span>
                          <span className="text-slate-500 ml-2">
                            · {log.userName} ({log.userRole})
                          </span>
                        </div>
                        <span className="text-slate-400 font-mono tabular-nums">
                          {new Date(log.createdAt).toLocaleString('pt-BR')}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* MILITARES LIST / FICHA INDIVIDUAL */}
          {section === 'militares' &&
            (selectedMilitarId && settings ? (
              <MilitarFichaView
                militarId={selectedMilitarId}
                folders={folders}
                settings={settings}
                currentUser={currentUser}
                userRole={currentUser.role}
                onBack={() => setSelectedMilitarId(null)}
                onDataChanged={loadWorkspaceData}
              />
            ) : (
              <div className="space-y-5">
                <div className="pb-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h1 className="text-2xl font-bold text-[#0F1F18]">
                      Cadastro Individual de Militares
                    </h1>
                    <p className="text-sm text-slate-600 mt-1">
                      Fichas individuais permanentes identificadas exclusivamente pelo RG PM.
                    </p>
                  </div>
                  {canEdit && (
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        onClick={() => navigateTo('importar')}
                        className="px-3.5 py-2 rounded-lg border border-[#0F291E] bg-[#F1F5F3] hover:bg-[#E4ECE8] text-[#0F291E] text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                      >
                        <FileUp className="w-4 h-4 text-[#B48A1E]" /> Importar Folha com IA
                      </button>
                      <button
                        onClick={() => {
                          setMilFormError('');
                          setShowNewMilitarModal(true);
                        }}
                        className="px-4 py-2 rounded-lg bg-[#0F291E] hover:bg-[#16422F] text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                      >
                        <Plus className="w-4 h-4 text-[#D4AF37]" /> Novo Militar
                      </button>
                    </div>
                  )}
                </div>

                {/* Search & Filters */}
                <div className="bg-white border border-slate-200 rounded-lg p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 text-xs">
                  <div className="lg:col-span-2 relative">
                    <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
                    <input
                      type="text"
                      value={milSearch}
                      onChange={(e) => setMilSearch(e.target.value)}
                      placeholder="Buscar por nome, RG PM ou UPM..."
                      className="w-full pl-9 pr-3 py-2 border border-slate-300 rounded-lg"
                    />
                  </div>
                  <select
                    value={milRankFilter}
                    onChange={(e) => setMilRankFilter(e.target.value)}
                    className="px-3 py-2 border border-slate-300 rounded-lg bg-white"
                  >
                    <option value="">Todos os Postos/Grad.</option>
                    {PMMT_RANKS.map((r) => (
                      <option key={r} value={r}>
                        {r}
                      </option>
                    ))}
                  </select>
                  <select
                    value={milFolderFilter}
                    onChange={(e) => setMilFolderFilter(e.target.value)}
                    className="px-3 py-2 border border-slate-300 rounded-lg bg-white"
                  >
                    <option value="">Todas as Pastas</option>
                    {folders
                      .filter((f) => !f.archived)
                      .map((f) => (
                        <option key={f.id} value={f.id}>
                          {f.name}
                        </option>
                      ))}
                  </select>
                  <select
                    value={milStatusFilter}
                    onChange={(e) => setMilStatusFilter(e.target.value)}
                    className="px-3 py-2 border border-slate-300 rounded-lg bg-white"
                  >
                    <option value="">Qualquer Alteração</option>
                    <option value="sem_alteracoes">Sem Alterações</option>
                    <option value="com_elogios">Com Elogios</option>
                    <option value="com_punicoes">Com Punições</option>
                  </select>
                </div>

                <div className="flex items-center justify-between text-xs text-slate-600">
                  <span className="tabular-nums">
                    Exibindo {filteredMilitares.length} militar(es)
                  </span>
                  <label className="inline-flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={showArchivedMil}
                      onChange={(e) => setShowArchivedMil(e.target.checked)}
                      className="rounded border-slate-300"
                    />
                    Mostrar cadastros arquivados
                  </label>
                </div>

                <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
                  {filteredMilitares.length === 0 ? (
                    <div className="p-10 text-center space-y-2">
                      <p className="text-sm font-medium text-slate-700">
                        Nenhum militar encontrado com os filtros atuais.
                      </p>
                      {canEdit && (
                        <button
                          onClick={() => setShowNewMilitarModal(true)}
                          className="mt-2 px-4 py-2 rounded-lg bg-[#0F291E] text-white text-xs font-semibold cursor-pointer"
                        >
                          Cadastrar Primeiro Militar
                        </button>
                      )}
                    </div>
                  ) : (
                    <div className="overflow-x-auto">
                      <table className="w-full text-left border-collapse text-xs">
                        <thead>
                          <tr className="bg-[#F8FAF9] border-b border-slate-200 text-slate-600">
                            <th className="py-3 px-4 font-semibold">Posto/Grad. & Nome</th>
                            <th className="py-3 px-4 font-semibold">RG PM</th>
                            <th className="py-3 px-4 font-semibold">UPM</th>
                            <th className="py-3 px-4 font-semibold">Comportamento</th>
                            <th className="py-3 px-4 font-semibold">Resumo de Alterações</th>
                            <th className="py-3 px-4 text-right font-semibold">Ação</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {filteredMilitares.map((m) => (
                            <tr
                              key={m.id}
                              onClick={() => setSelectedMilitarId(m.id)}
                              className="hover:bg-slate-50 cursor-pointer"
                            >
                              <td className="py-3 px-4">
                                <p className="font-semibold text-[#0F1F18]">
                                  {m.rank} {m.fullName}
                                </p>
                                <p className="text-[11px] text-slate-500">
                                  {m.functionalStatus}
                                  {m.folderId
                                    ? ` · ${folders.find((f) => f.id === m.folderId)?.name || ''}`
                                    : ''}
                                </p>
                              </td>
                              <td className="py-3 px-4 font-mono tabular-nums font-medium text-slate-800">
                                {m.rgPm}
                              </td>
                              <td className="py-3 px-4 text-slate-600">{m.upm || '—'}</td>
                              <td className="py-3 px-4 text-slate-700">{m.behavior || '—'}</td>
                              <td className="py-3 px-4 text-slate-600 tabular-nums">
                                {m.totalRecords === 0
                                  ? 'Sem alterações'
                                  : `${m.elogiosCount} elogio(s) · ${m.punicoesCount} punição(ões) · ${m.totalRecords} total`}
                              </td>
                              <td className="py-3 px-4 text-right">
                                <span className="text-[#0F291E] font-semibold hover:underline">
                                  Abrir Ficha
                                </span>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              </div>
            ))}

          {/* IMPORTAR */}
          {section === 'importar' && canEdit && (
            <ImportView
              militares={militares}
              onImportComplete={loadWorkspaceData}
              onGoToConference={() => navigateTo('conferencia')}
              onOpenMilitar={openMilitar}
            />
          )}

          {/* CONFERÊNCIA */}
          {section === 'conferencia' && (
            <ConferenceView
              militares={militares}
              userRole={currentUser.role}
              onOpenMilitar={openMilitar}
              onDataChanged={loadWorkspaceData}
            />
          )}

          {/* PASTAS */}
          {section === 'pastas' && (
            <FoldersView
              folders={folders}
              militares={militares}
              userRole={currentUser.role}
              onOpenMilitar={openMilitar}
              onDataChanged={loadWorkspaceData}
            />
          )}

          {/* EXTRATOS E LOTE */}
          {section === 'extratos' && settings && (
            <BatchExtractsView
              folders={folders}
              militares={militares}
              settings={settings}
              currentUser={currentUser}
              userRole={currentUser.role}
              onDataChanged={loadWorkspaceData}
            />
          )}

          {/* EXTRATO DE FÉRIAS E LICENÇA PRÊMIO */}
          {section === 'ferias_lp' && settings && (
            <VacationLpView
              militares={militares}
              settings={settings}
              currentUser={currentUser}
              userRole={currentUser.role}
              onDataChanged={loadWorkspaceData}
            />
          )}

          {/* HISTÓRICO */}
          {section === 'historico' && (
            <div className="space-y-5">
              <div className="pb-4 border-b border-slate-200">
                <h1 className="text-2xl font-bold text-[#0F1F18]">
                  Histórico Geral de Operações e Auditoria
                </h1>
                <p className="text-sm text-slate-600 mt-1">
                  Registro permanente de cadastros, importações, correções manuais, movimentações de pastas e emissão de extratos.
                </p>
              </div>
              <div className="bg-white border border-slate-200 rounded-lg divide-y divide-slate-100">
                {allLogs.length === 0 ? (
                  <p className="p-8 text-center text-sm text-slate-500">
                    Nenhum evento registrado.
                  </p>
                ) : (
                  allLogs.map((l) => (
                    <div
                      key={l.id}
                      className="p-4 flex flex-wrap items-center justify-between gap-2 text-xs"
                    >
                      <div>
                        <p className="font-semibold text-[#0F1F18]">{l.details}</p>
                        <p className="text-slate-500 mt-0.5">
                          Responsável: {l.userName} ({l.userRole}) · Operação: {l.action}
                        </p>
                      </div>
                      <span className="text-slate-400 font-mono tabular-nums">
                        {new Date(l.createdAt).toLocaleString('pt-BR')}
                      </span>
                    </div>
                  ))
                )}
              </div>
            </div>
          )}

          {/* ARMAZENAMENTO NO COMPUTADOR (PC) */}
          {section === 'armazenamento' && (
            <LocalStorageView
              userRole={currentUser.role}
              onDataChanged={loadWorkspaceData}
              onOpenMilitar={openMilitar}
            />
          )}

          {/* CONFIGURAÇÕES E USUÁRIOS */}
          {section === 'configuracoes' && settings && (
            <SettingsAndUsersView
              settings={settings}
              currentUser={currentUser}
              onSettingsUpdated={(next) => setSettings(next)}
              onUserUpdated={(next) => setCurrentUser(next)}
              onDataChanged={loadWorkspaceData}
            />
          )}
        </main>
      </div>

      {/* Modal: Cadastrar Novo Militar */}
      {showNewMilitarModal && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white border border-slate-200 rounded-xl max-w-2xl w-full p-6 space-y-5 shadow-xl my-8">
            <div className="flex items-center justify-between pb-3 border-b border-slate-200">
              <h2 className="text-lg font-bold text-[#0F1F18]">
                Cadastrar Novo Policial Militar
              </h2>
              <button
                onClick={() => setShowNewMilitarModal(false)}
                className="p-1 text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {milFormError && (
              <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-red-800 text-xs flex items-start gap-2">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{milFormError}</span>
              </div>
            )}

            <form onSubmit={handleCreateMilitar} className="space-y-4 text-xs">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="sm:col-span-2">
                  <label className="block font-semibold text-slate-700 mb-1">
                    Nome Completo *
                  </label>
                  <input
                    type="text"
                    required
                    value={newMil.fullName}
                    onChange={(e) => setNewMil({ ...newMil, fullName: e.target.value })}
                    placeholder="Ex: Carlos Eduardo Vicensotti"
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg"
                  />
                </div>

                <div>
                  <label className="block font-semibold text-slate-700 mb-1">
                    Posto / Graduação *
                  </label>
                  <select
                    value={newMil.rank}
                    onChange={(e) => setNewMil({ ...newMil, rank: e.target.value })}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg bg-white"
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
                    RG PM (Identificador Único) *
                  </label>
                  <input
                    type="text"
                    required
                    value={newMil.rgPm}
                    onChange={(e) => setNewMil({ ...newMil, rgPm: e.target.value })}
                    placeholder="Ex: 887.412"
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg font-mono"
                  />
                </div>

                <div>
                  <label className="block font-semibold text-slate-700 mb-1">
                    Matrícula Funcional
                  </label>
                  <input
                    type="text"
                    value={newMil.matricula}
                    onChange={(e) => setNewMil({ ...newMil, matricula: e.target.value })}
                    placeholder="Ex: 258936"
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg font-mono"
                  />
                </div>

                <div>
                  <label className="block font-semibold text-slate-700 mb-1">
                    Data de Inclusão na PMMT
                  </label>
                  <input
                    type="text"
                    value={newMil.inclusionDate}
                    onChange={(e) => setNewMil({ ...newMil, inclusionDate: e.target.value })}
                    placeholder="Ex: 01/03/2018"
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg"
                  />
                </div>

                <div>
                  <label className="block font-semibold text-slate-700 mb-1">
                    Número do BGE/BCG de Inclusão
                  </label>
                  <input
                    type="text"
                    value={newMil.inclusionBulletin}
                    onChange={(e) =>
                      setNewMil({ ...newMil, inclusionBulletin: e.target.value })
                    }
                    placeholder="Ex: BGE nº 042/2018"
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg"
                  />
                </div>

                <div>
                  <label className="block font-semibold text-slate-700 mb-1">
                    Unidade Policial Militar (UPM)
                  </label>
                  <input
                    type="text"
                    value={newMil.upm}
                    onChange={(e) => setNewMil({ ...newMil, upm: e.target.value })}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg"
                  />
                </div>

                <div>
                  <label className="block font-semibold text-slate-700 mb-1">
                    Classificação de Comportamento
                  </label>
                  <select
                    value={newMil.behavior}
                    onChange={(e) => setNewMil({ ...newMil, behavior: e.target.value })}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg bg-white"
                  >
                    {BEHAVIOR_CLASSIFICATIONS.map((b) => (
                      <option key={b} value={b}>
                        {b}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block font-semibold text-slate-700 mb-1">
                    Situação Funcional
                  </label>
                  <select
                    value={newMil.functionalStatus}
                    onChange={(e) =>
                      setNewMil({ ...newMil, functionalStatus: e.target.value })
                    }
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg bg-white"
                  >
                    {FUNCTIONAL_STATUSES.map((s) => (
                      <option key={s} value={s}>
                        {s}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Pasta</label>
                  <select
                    value={newMil.folderId}
                    onChange={(e) => setNewMil({ ...newMil, folderId: e.target.value })}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg bg-white"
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

                <div className="sm:col-span-2">
                  <label className="block font-semibold text-slate-700 mb-1">
                    Observações Administrativas
                  </label>
                  <textarea
                    rows={2}
                    value={newMil.notes}
                    onChange={(e) => setNewMil({ ...newMil, notes: e.target.value })}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg"
                  />
                </div>
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowNewMilitarModal(false)}
                  className="px-4 py-2 rounded-lg border border-slate-300 text-slate-700 font-semibold cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={savingNewMil}
                  className="px-4 py-2 rounded-lg bg-[#0F291E] hover:bg-[#16422F] text-white font-semibold cursor-pointer"
                >
                  {savingNewMil ? 'Salvando...' : 'Salvar Cadastro'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
