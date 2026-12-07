import React, { useEffect, useState } from 'react';
import {
  Database,
  Download,
  Save,
  Shield,
  Upload,
  UserPlus,
  Users,
} from 'lucide-react';
import { apiDownload, apiJson } from '../lib/api';
import {
  PMMT_RANKS,
  type AuthUser,
  type SystemSettings,
  type UserRole,
} from '../types/pmmt';

interface SettingsAndUsersViewProps {
  settings: SystemSettings;
  currentUser: AuthUser;
  onSettingsUpdated: (next: SystemSettings) => void;
  onUserUpdated: (next: AuthUser) => void;
  onDataChanged: () => void;
}

export function SettingsAndUsersView({
  settings,
  currentUser,
  onSettingsUpdated,
  onUserUpdated,
  onDataChanged,
}: SettingsAndUsersViewProps) {
  const isAdmin = currentUser.role === 'administrador';

  const [profileFullName, setProfileFullName] = useState(currentUser.fullName);
  const [profileRank, setProfileRank] = useState(currentUser.rank);
  const [profileRgPm, setProfileRgPm] = useState(currentUser.rgPm || '');
  const [profileTitle, setProfileTitle] = useState(currentUser.functionalTitle || '');
  const [savingProfile, setSavingProfile] = useState(false);

  const [form, setForm] = useState<SystemSettings>(settings);
  const [savingSettings, setSavingSettings] = useState(false);

  const [users, setUsers] = useState<AuthUser[]>([]);
  const [newUsername, setNewUsername] = useState('');
  const [newFullName, setNewFullName] = useState('');
  const [newRank, setNewRank] = useState<string>('Sd PM');
  const [newRgPm, setNewRgPm] = useState('');
  const [newFunctionalTitle, setNewFunctionalTitle] = useState('');
  const [newRole, setNewRole] = useState<UserRole>('operador');
  const [newPassword, setNewPassword] = useState('');

  const [error, setError] = useState('');
  const [feedback, setFeedback] = useState('');

  const loadUsers = async () => {
    if (!isAdmin) return;
    try {
      const data = await apiJson<{ users: AuthUser[] }>('/api/users');
      setUsers(data.users);
    } catch {
      // handled
    }
  };

  useEffect(() => {
    setForm(settings);
    loadUsers();
  }, [settings, isAdmin]);

  useEffect(() => {
    setProfileFullName(currentUser.fullName);
    setProfileRank(currentUser.rank);
    setProfileRgPm(currentUser.rgPm || '');
    setProfileTitle(currentUser.functionalTitle || '');
  }, [currentUser]);

  const handleSaveOwnProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingProfile(true);
    setError('');
    setFeedback('');
    try {
      const res = await apiJson<{ user: AuthUser }>('/api/auth/me', {
        method: 'PATCH',
        body: JSON.stringify({
          fullName: profileFullName,
          rank: profileRank,
          rgPm: profileRgPm,
          functionalTitle: profileTitle,
        }),
      });
      onUserUpdated(res.user);
      setFeedback('Seus dados de responsável pela confecção de documentos foram atualizados.');
      if (isAdmin) await loadUsers();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao atualizar perfil.');
    } finally {
      setSavingProfile(false);
    }
  };

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isAdmin) return;
    setSavingSettings(true);
    setError('');
    setFeedback('');
    try {
      const res = await apiJson<{ settings: SystemSettings }>('/api/settings', {
        method: 'PATCH',
        body: JSON.stringify(form),
      });
      onSettingsUpdated(res.settings);
      setFeedback('Parâmetros institucionais e dados do comandante atualizados.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao salvar configurações.');
    } finally {
      setSavingSettings(false);
    }
  };

  const handleCreateUser = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setFeedback('');
    try {
      await apiJson('/api/users', {
        method: 'POST',
        body: JSON.stringify({
          username: newUsername,
          fullName: newFullName,
          rank: newRank,
          rgPm: newRgPm,
          functionalTitle: newFunctionalTitle,
          role: newRole,
          password: newPassword,
        }),
      });
      setNewUsername('');
      setNewFullName('');
      setNewRgPm('');
      setNewFunctionalTitle('');
      setNewPassword('');
      setFeedback('Usuário cadastrado com sucesso.');
      await loadUsers();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao cadastrar usuário.');
    }
  };

  const handleToggleUserActive = async (u: AuthUser) => {
    setError('');
    try {
      await apiJson(`/api/users/${u.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ active: !u.active }),
      });
      await loadUsers();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao atualizar usuário.');
    }
  };

  const handleChangeRole = async (u: AuthUser, role: UserRole) => {
    setError('');
    try {
      await apiJson(`/api/users/${u.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ role }),
      });
      await loadUsers();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao alterar perfil.');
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
      setFeedback('Backup restaurado com sucesso no banco de dados.');
      onDataChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao restaurar backup.');
    } finally {
      e.target.value = '';
    }
  };

  return (
    <div className="space-y-6">
      <div className="pb-4 border-b border-slate-200">
        <h1 className="text-2xl font-bold text-[#0F1F18]">
          Configurações Institucionais, Perfis e Backup
        </h1>
        <p className="text-sm text-slate-600 mt-1">
          Configure os dados do Comandante, o cabeçalho oficial dos Extratos, o controle de usuários (RBAC) e a cópia de segurança.
        </p>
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

      {/* Meu Perfil Funcional (Responsável pela Confecção) */}
      <form
        onSubmit={handleSaveOwnProfile}
        className="bg-white border border-slate-200 rounded-lg p-6 space-y-4"
      >
        <div>
          <h2 className="text-base font-semibold text-[#0F1F18] flex items-center gap-2">
            <Users className="w-4 h-4 text-[#0F291E]" />
            Meu Perfil Funcional (Responsável pela Confecção dos Extratos)
          </h2>
          <p className="text-xs text-slate-600 mt-1">
            Estes dados identificam automaticamente você (usuário conectado @{currentUser.username}) no texto de encerramento dos Extratos que confeccionar, mantendo a assinatura final do Comandante.
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
          <div>
            <label className="block font-semibold text-slate-700 mb-1">Posto / Graduação</label>
            <select
              value={profileRank}
              onChange={(e) => setProfileRank(e.target.value)}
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
            <label className="block font-semibold text-slate-700 mb-1">Nome Completo</label>
            <input
              type="text"
              required
              value={profileFullName}
              onChange={(e) => setProfileFullName(e.target.value)}
              className="w-full px-3 py-2 border border-slate-300 rounded-lg"
            />
          </div>
          <div>
            <label className="block font-semibold text-slate-700 mb-1">RG PM (opcional)</label>
            <input
              type="text"
              value={profileRgPm}
              onChange={(e) => setProfileRgPm(e.target.value)}
              placeholder="Ex: 885.898"
              className="w-full px-3 py-2 border border-slate-300 rounded-lg font-mono"
            />
          </div>
          <div>
            <label className="block font-semibold text-slate-700 mb-1">Função / Setor (opcional)</label>
            <input
              type="text"
              value={profileTitle}
              onChange={(e) => setProfileTitle(e.target.value)}
              placeholder="Auxiliar da Divisão Administrativa/NPM de Salto do Céu"
              className="w-full px-3 py-2 border border-slate-300 rounded-lg"
            />
          </div>
        </div>

        <div className="flex justify-end">
          <button
            type="submit"
            disabled={savingProfile}
            className="px-4 py-2 rounded-lg bg-[#0F291E] hover:bg-[#16422F] text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
          >
            <Save className="w-3.5 h-3.5 text-[#D4AF37]" />
            {savingProfile ? 'Salvando...' : 'Salvar Meu Perfil'}
          </button>
        </div>
      </form>

      {/* Parâmetros Institucionais */}
      <form
        onSubmit={handleSaveSettings}
        className="bg-white border border-slate-200 rounded-lg p-6 space-y-4"
      >
        <h2 className="text-base font-semibold text-[#0F1F18] flex items-center gap-2">
          <Shield className="w-4 h-4 text-[#0F291E]" />
          Cabeçalho Oficial e Dados do Comandante
        </h2>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
          <div>
            <label className="block font-semibold text-slate-700 mb-1">Cabeçalho Linha 1</label>
            <input
              type="text"
              disabled={!isAdmin}
              value={form.institutionHeaderLine1}
              onChange={(e) => setForm({ ...form, institutionHeaderLine1: e.target.value })}
              className="w-full px-3 py-2 border border-slate-300 rounded-lg disabled:bg-slate-50"
            />
          </div>
          <div>
            <label className="block font-semibold text-slate-700 mb-1">Cabeçalho Linha 2</label>
            <input
              type="text"
              disabled={!isAdmin}
              value={form.institutionHeaderLine2}
              onChange={(e) => setForm({ ...form, institutionHeaderLine2: e.target.value })}
              className="w-full px-3 py-2 border border-slate-300 rounded-lg disabled:bg-slate-50"
            />
          </div>
          <div>
            <label className="block font-semibold text-slate-700 mb-1">Cabeçalho Linha 3</label>
            <input
              type="text"
              disabled={!isAdmin}
              value={form.institutionHeaderLine3}
              onChange={(e) => setForm({ ...form, institutionHeaderLine3: e.target.value })}
              className="w-full px-3 py-2 border border-slate-300 rounded-lg disabled:bg-slate-50"
            />
          </div>
          <div>
            <label className="block font-semibold text-slate-700 mb-1">Cabeçalho Linha 4</label>
            <input
              type="text"
              disabled={!isAdmin}
              value={form.institutionHeaderLine4}
              onChange={(e) => setForm({ ...form, institutionHeaderLine4: e.target.value })}
              className="w-full px-3 py-2 border border-slate-300 rounded-lg disabled:bg-slate-50"
            />
          </div>

          <div>
            <label className="block font-semibold text-slate-700 mb-1">
              Localidade do Quartel
            </label>
            <input
              type="text"
              disabled={!isAdmin}
              value={form.unitLocation}
              onChange={(e) => setForm({ ...form, unitLocation: e.target.value })}
              className="w-full px-3 py-2 border border-slate-300 rounded-lg disabled:bg-slate-50"
            />
          </div>

          <div>
            <label className="block font-semibold text-slate-700 mb-1">
              Nome Completo do Comandante
            </label>
            <input
              type="text"
              disabled={!isAdmin}
              value={form.commanderName}
              onChange={(e) => setForm({ ...form, commanderName: e.target.value })}
              className="w-full px-3 py-2 border border-slate-300 rounded-lg disabled:bg-slate-50"
            />
          </div>

          <div>
            <label className="block font-semibold text-slate-700 mb-1">
              Posto / Graduação do Comandante
            </label>
            <input
              type="text"
              disabled={!isAdmin}
              value={form.commanderRank}
              onChange={(e) => setForm({ ...form, commanderRank: e.target.value })}
              className="w-full px-3 py-2 border border-slate-300 rounded-lg disabled:bg-slate-50"
            />
          </div>

          <div>
            <label className="block font-semibold text-slate-700 mb-1">
              RG PM do Comandante
            </label>
            <input
              type="text"
              disabled={!isAdmin}
              value={form.commanderRgPm}
              onChange={(e) => setForm({ ...form, commanderRgPm: e.target.value })}
              className="w-full px-3 py-2 border border-slate-300 rounded-lg font-mono disabled:bg-slate-50"
            />
          </div>

          <div className="md:col-span-2">
            <label className="block font-semibold text-slate-700 mb-1">
              Cargo / Função do Comandante
            </label>
            <input
              type="text"
              disabled={!isAdmin}
              value={form.commanderTitle}
              onChange={(e) => setForm({ ...form, commanderTitle: e.target.value })}
              className="w-full px-3 py-2 border border-slate-300 rounded-lg disabled:bg-slate-50"
            />
          </div>

          <div className="md:col-span-2">
            <label className="block font-semibold text-slate-700 mb-1">
              Texto de Encerramento (responsável: [POSTO_RESPONSAVEL], [NOME_RESPONSAVEL], [RG_RESPONSAVEL], [CARGO_RESPONSAVEL] · comandante: [POSTO_COMANDANTE], [NOME_COMANDANTE], [RG_COMANDANTE], [CARGO_COMANDANTE])
            </label>
            <textarea
              rows={3}
              disabled={!isAdmin}
              value={form.closingTemplate}
              onChange={(e) => setForm({ ...form, closingTemplate: e.target.value })}
              className="w-full px-3 py-2 border border-slate-300 rounded-lg disabled:bg-slate-50"
            />
          </div>
        </div>

        {isAdmin && (
          <div className="flex justify-end">
            <button
              type="submit"
              disabled={savingSettings}
              className="px-4 py-2 rounded-lg bg-[#0F291E] hover:bg-[#16422F] text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Save className="w-3.5 h-3.5 text-[#D4AF37]" />
              {savingSettings ? 'Salvando...' : 'Salvar Parâmetros'}
            </button>
          </div>
        )}
      </form>

      {/* Usuários e Permissões (Somente Administrador) */}
      {isAdmin && (
        <div className="bg-white border border-slate-200 rounded-lg p-6 space-y-5">
          <h2 className="text-base font-semibold text-[#0F1F18] flex items-center gap-2">
            <Users className="w-4 h-4 text-[#0F291E]" />
            Controle de Usuários e Perfis de Acesso
          </h2>

          <form
            onSubmit={handleCreateUser}
            className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 p-4 bg-[#F8FAF9] border border-slate-200 rounded-lg text-xs items-end"
          >
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Usuário</label>
              <input
                type="text"
                required
                value={newUsername}
                onChange={(e) => setNewUsername(e.target.value)}
                placeholder="operador.npm"
                className="w-full px-2.5 py-2 border border-slate-300 rounded-lg bg-white"
              />
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Nome Completo</label>
              <input
                type="text"
                required
                value={newFullName}
                onChange={(e) => setNewFullName(e.target.value)}
                placeholder="Nome do militar"
                className="w-full px-2.5 py-2 border border-slate-300 rounded-lg bg-white"
              />
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Posto/Grad.</label>
              <select
                value={newRank}
                onChange={(e) => setNewRank(e.target.value)}
                className="w-full px-2.5 py-2 border border-slate-300 rounded-lg bg-white"
              >
                {PMMT_RANKS.map((r) => (
                  <option key={r} value={r}>
                    {r}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">RG PM (opcional)</label>
              <input
                type="text"
                value={newRgPm}
                onChange={(e) => setNewRgPm(e.target.value)}
                placeholder="Ex: 885.898"
                className="w-full px-2.5 py-2 border border-slate-300 rounded-lg bg-white"
              />
            </div>
            <div className="sm:col-span-2">
              <label className="block font-semibold text-slate-700 mb-1">Função / Setor (opcional)</label>
              <input
                type="text"
                value={newFunctionalTitle}
                onChange={(e) => setNewFunctionalTitle(e.target.value)}
                placeholder="Ex: Auxiliar da Divisão Administrativa/NPM de Salto do Céu"
                className="w-full px-2.5 py-2 border border-slate-300 rounded-lg bg-white"
              />
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Perfil</label>
              <select
                value={newRole}
                onChange={(e) => setNewRole(e.target.value as UserRole)}
                className="w-full px-2.5 py-2 border border-slate-300 rounded-lg bg-white"
              >
                <option value="administrador">Administrador</option>
                <option value="operador">Operador</option>
                <option value="consulta">Consulta</option>
              </select>
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Senha Inicial</label>
              <div className="flex gap-2">
                <input
                  type="password"
                  required
                  minLength={6}
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  placeholder="Mín. 6"
                  className="w-full px-2.5 py-2 border border-slate-300 rounded-lg bg-white"
                />
                <button
                  type="submit"
                  className="px-3 py-2 rounded-lg bg-[#0F291E] text-white font-semibold shrink-0 inline-flex items-center gap-1 cursor-pointer"
                  title="Cadastrar usuário"
                >
                  <UserPlus className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          </form>

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-200 text-slate-500">
                  <th className="py-2 pr-4 font-semibold">Usuário</th>
                  <th className="py-2 pr-4 font-semibold">Nome / Posto / Função</th>
                  <th className="py-2 pr-4 font-semibold">Perfil</th>
                  <th className="py-2 pr-4 font-semibold">Situação</th>
                  <th className="py-2 text-right font-semibold">Ações</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {users.map((u) => (
                  <tr key={u.id}>
                    <td className="py-2.5 pr-4 font-mono">{u.username}</td>
                    <td className="py-2.5 pr-4 font-medium text-[#0F1F18]">
                      <div>
                        {u.rank} {u.fullName}
                        {u.rgPm ? <span className="text-slate-500 font-mono ml-2">RG {u.rgPm}</span> : null}
                      </div>
                      {u.functionalTitle ? (
                        <div className="text-[11px] font-normal text-slate-500">{u.functionalTitle}</div>
                      ) : null}
                    </td>
                    <td className="py-2.5 pr-4">
                      <select
                        value={u.role}
                        disabled={u.id === currentUser.id}
                        onChange={(e) => handleChangeRole(u, e.target.value as UserRole)}
                        className="px-2 py-1 border border-slate-300 rounded bg-white disabled:bg-slate-50"
                      >
                        <option value="administrador">Administrador</option>
                        <option value="operador">Operador</option>
                        <option value="consulta">Consulta</option>
                      </select>
                    </td>
                    <td className="py-2.5 pr-4">
                      {u.active ? 'Ativo' : 'Inativo'}
                    </td>
                    <td className="py-2.5 text-right">
                      {u.id !== currentUser.id && (
                        <button
                          onClick={() => handleToggleUserActive(u)}
                          className="px-2.5 py-1 rounded border border-slate-300 hover:bg-slate-50 font-medium cursor-pointer"
                        >
                          {u.active ? 'Desativar' : 'Reativar'}
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Backup e Recuperação (Somente Administrador) */}
      {isAdmin && (
        <div className="bg-white border border-slate-200 rounded-lg p-6 space-y-4">
          <h2 className="text-base font-semibold text-[#0F1F18] flex items-center gap-2">
            <Database className="w-4 h-4 text-[#0F291E]" />
            Backup e Recuperação do Banco de Dados
          </h2>
          <p className="text-xs text-slate-600">
            Exporte uma cópia integral de todos os cadastros, pastas, registros, documentos e histórico de auditoria ou restaure um backup anterior.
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
              <Download className="w-3.5 h-3.5 text-[#D4AF37]" /> Exportar Backup Completo (JSON)
            </button>

            <label className="px-4 py-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-800 inline-flex items-center gap-2 cursor-pointer">
              <Upload className="w-3.5 h-3.5" /> Restaurar Backup (JSON)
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
    </div>
  );
}
