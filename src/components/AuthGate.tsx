import React, { useState } from 'react';
import { Lock, Shield, UserPlus, LogIn, AlertCircle } from 'lucide-react';
import { apiJson, setAuthToken } from '../lib/api';
import { PMMT_RANKS, type AuthUser } from '../types/pmmt';

interface AuthGateProps {
  needsSetup: boolean;
  onAuthenticated: (user: AuthUser) => void;
}

export function PmmtCrest({ className = 'w-11 h-12' }: { className?: string }) {
  return (
    <div
      className={`rounded-lg overflow-hidden border border-[#C59B27]/80 bg-[#0B1F17] p-0.5 shadow-sm flex items-center justify-center ${className}`}
    >
      <img
        src="/assets/aistudio/image_47d3bbaf.png"
        alt="Brasão do 17º Batalhão PMMT"
        className="w-full h-full object-contain rounded-[5px]"
      />
    </div>
  );
}

export function AuthGate({ needsSetup, onAuthenticated }: AuthGateProps) {
  const [username, setUsername] = useState('');
  const [fullName, setFullName] = useState('');
  const [rank, setRank] = useState<string>('Cap PM');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');

    if (needsSetup && password !== confirmPassword) {
      setError('As senhas digitadas não coincidem.');
      return;
    }

    setLoading(true);
    try {
      const endpoint = needsSetup ? '/api/auth/setup-admin' : '/api/auth/login';
      const payload = needsSetup
        ? { username, fullName, rank, password }
        : { username, password };

      const res = await apiJson<{ token: string; user: AuthUser }>(endpoint, {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      setAuthToken(res.token);
      onAuthenticated(res.user);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Falha na autenticação.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#0B1F17] flex flex-col justify-center py-12 px-4 sm:px-6 lg:px-8">
      <div className="max-w-md w-full mx-auto">
        <div className="flex flex-col items-center text-center mb-8">
          <PmmtCrest className="w-20 h-24 mb-4" />
          <p className="text-xs font-medium tracking-widest text-[#D4AF37] uppercase">
            Polícia Militar do Estado de Mato Grosso
          </p>
          <h1 className="mt-2 text-2xl font-bold text-white tracking-tight text-balance">
            SISTEMA DE GESTÃO ADMINISTRATIVA – PMMT
          </h1>
          <p className="mt-2 text-sm text-slate-300">
            6º Comando Regional · 17º Batalhão de Mirassol d’Oeste · Divisão Administrativa
          </p>
        </div>

        <div className="bg-white rounded-xl border border-slate-200 p-8 shadow-xl">
          <div className="flex items-center gap-3 pb-5 mb-6 border-b border-slate-200">
            <div className="w-10 h-10 rounded-lg bg-[#0F291E] text-[#D4AF37] flex items-center justify-center shrink-0">
              {needsSetup ? <UserPlus className="w-5 h-5" /> : <Shield className="w-5 h-5" />}
            </div>
            <div>
              <h2 className="text-lg font-semibold text-[#0F1F18]">
                {needsSetup ? 'Configuração Inicial do Administrador' : 'Acesso Restrito ao Sistema'}
              </h2>
              <p className="text-xs text-slate-500">
                {needsSetup
                  ? 'Cadastre o primeiro usuário Administrador responsável pela unidade.'
                  : 'Informe suas credenciais funcionais para acessar os prontuários.'}
              </p>
            </div>
          </div>

          {error && (
            <div className="mb-5 p-3 rounded-lg bg-red-50 border border-red-200 text-red-800 text-sm flex items-start gap-2.5">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-red-600" />
              <span>{error}</span>
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-4">
            {needsSetup && (
              <>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                    Nome Completo do Administrador
                  </label>
                  <input
                    type="text"
                    required
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    placeholder="Ex: João Silva Santos"
                    className="w-full px-3.5 py-2.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#16422F] focus:border-[#16422F]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                    Posto / Graduação
                  </label>
                  <select
                    value={rank}
                    onChange={(e) => setRank(e.target.value)}
                    className="w-full px-3.5 py-2.5 text-sm border border-slate-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-[#16422F]"
                  >
                    {PMMT_RANKS.map((r) => (
                      <option key={r} value={r}>
                        {r}
                      </option>
                    ))}
                  </select>
                </div>
              </>
            )}

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                Usuário de Acesso
              </label>
              <input
                type="text"
                required
                autoComplete="username"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                placeholder={needsSetup ? 'Ex: admin.17bpm' : 'Digite seu usuário'}
                className="w-full px-3.5 py-2.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#16422F] focus:border-[#16422F]"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                Senha
              </label>
              <input
                type="password"
                required
                minLength={6}
                autoComplete={needsSetup ? 'new-password' : 'current-password'}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Mínimo 6 caracteres"
                className="w-full px-3.5 py-2.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#16422F] focus:border-[#16422F]"
              />
            </div>

            {needsSetup && (
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Confirmar Senha
                </label>
                <input
                  type="password"
                  required
                  minLength={6}
                  autoComplete="new-password"
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  placeholder="Repita a senha"
                  className="w-full px-3.5 py-2.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#16422F] focus:border-[#16422F]"
                />
              </div>
            )}

            <button
              type="submit"
              disabled={loading}
              className="w-full mt-2 py-2.5 px-4 rounded-lg bg-[#0F291E] hover:bg-[#16422F] text-white font-semibold text-sm flex items-center justify-center gap-2 transition-colors disabled:opacity-60 cursor-pointer"
            >
              {needsSetup ? <Lock className="w-4 h-4 text-[#D4AF37]" /> : <LogIn className="w-4 h-4 text-[#D4AF37]" />}
              <span>
                {loading
                  ? 'Processando...'
                  : needsSetup
                    ? 'Criar Administrador e Acessar'
                    : 'Entrar no Sistema'}
              </span>
            </button>
          </form>
        </div>

        <p className="mt-6 text-center text-xs text-slate-400">
          Ambiente administrativo protegido · Acesso auditado conforme normas de proteção de dados funcionais.
        </p>
      </div>
    </div>
  );
}
