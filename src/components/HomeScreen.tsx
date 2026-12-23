import {
  ChevronRight,
  History,
  Lock,
  Plus,
  Smartphone,
  Trophy,
} from 'lucide-react';
import { useState } from 'react';
import { getSportDisplayName } from '../engine/sports';
import {
  getTournamentExpirationAnchor,
  isTournamentExpired,
  TOURNAMENT_EXPIRATION_MS,
} from '../services/storage';
import type { Tournament } from '../types/tournament';
import { FutevoleiBall } from './FutevoleiBall';

const DEVELOPER_INSTAGRAM_URL =
  'https://www.instagram.com/luiz_jaques23?lqvp=MW5pamVsYXJveG05aA%3D%3D&utm_source=qr';

interface HomeScreenProps {
  tournaments: Tournament[];
  onNewTournament: () => void;
  onOpenTournament: (id: string) => void;
  onOpenHistory: () => void;
  showIosInstallHint: boolean;
}

export function HomeScreen({
  tournaments,
  onNewTournament,
  onOpenTournament,
  onOpenHistory,
  showIosInstallHint,
}: HomeScreenProps) {
  const [filter, setFilter] = useState<'all' | 'active' | 'finished'>('all');

  const sortedTournaments = [...tournaments]
    .filter((t) => !isTournamentExpired(t))
    .sort((a, b) => (b.updatedAt ?? b.createdAt ?? 0) - (a.updatedAt ?? a.createdAt ?? 0));

  const formatRemaining24h = (t: Tournament): string => {
    const anchor = getTournamentExpirationAnchor(t);
    if (anchor === null) return 'Expira em breve';
    const remainingMs = Math.max(0, TOURNAMENT_EXPIRATION_MS - (Date.now() - anchor));
    const hours = Math.floor(remainingMs / (60 * 60 * 1000));
    const mins = Math.floor((remainingMs % (60 * 60 * 1000)) / (60 * 1000));
    if (hours >= 1) return `Expira em ${hours}h`;
    return `Expira em ${Math.max(1, mins)}min`;
  };
  const activeCount = sortedTournaments.filter((t) => t.status !== 'finished').length;
  const finishedCount = sortedTournaments.filter((t) => t.status === 'finished').length;

  const visibleTournaments = sortedTournaments.filter((t) => {
    if (filter === 'active') return t.status !== 'finished';
    if (filter === 'finished') return t.status === 'finished';
    return true;
  });

  return (
    <main className="max-w-3xl mx-auto px-4 py-6 space-y-6 pb-12">
      {/* Hero Card - 60% #0131CD + 30% #FFFFFF + 10% #B9FC01 */}
      <section className="relative overflow-hidden rounded-3xl bg-[#01249B] dark:bg-[#011663] text-white p-6 sm:p-8 shadow-2xl border-2 border-white/25">
        {/* Court line accent */}
        <div className="absolute right-4 top-4 bottom-4 w-24 border-2 border-white/15 rounded-2xl pointer-events-none" />
        <div className="absolute -right-6 -bottom-6 opacity-20 pointer-events-none">
          <FutevoleiBall className="w-40 h-40" />
        </div>

        <div className="relative space-y-4">
          <span className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-[#B9FC01]/20 text-[#B9FC01] text-xs font-extrabold uppercase tracking-wider border border-[#B9FC01]/50">
            100% Offline • Tempo Real
          </span>
          <h2 className="font-score text-4xl sm:text-5xl font-extrabold uppercase tracking-wide leading-none text-white">
            Gerencie seu Torneio na Quadra
          </h2>

          <div className="pt-2 flex flex-col sm:flex-row gap-3">
            <button
              type="button"
              onClick={onNewTournament}
              className="h-14 px-6 rounded-2xl bg-[#B9FC01] hover:brightness-95 text-[#041654] font-extrabold text-base flex items-center justify-center gap-2 shadow-lg shadow-black/20 active:scale-[0.98] transition"
            >
              <Plus className="w-6 h-6 stroke-[2.75]" />
              Novo Torneio
            </button>
            <button
              type="button"
              onClick={onOpenHistory}
              className="h-14 px-5 rounded-2xl bg-white/15 hover:bg-white/20 text-white font-bold text-sm flex items-center justify-center gap-2 border border-white/30 active:scale-[0.98] transition"
            >
              <History className="w-5 h-5 text-[#B9FC01]" />
              Histórico ({finishedCount})
            </button>
          </div>
        </div>
      </section>

      {/* Created / Saved Tournaments Listing */}
      <section className="space-y-3">
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <h3 className="text-sm font-extrabold uppercase tracking-wider text-white/95">
            Torneios Criados ({sortedTournaments.length})
          </h3>
          {sortedTournaments.length > 0 && (
            <div className="flex items-center gap-1.5 flex-wrap">
              {[
                { id: 'all', label: `Todos (${sortedTournaments.length})` },
                { id: 'active', label: `Ativos (${activeCount})` },
                { id: 'finished', label: `Finalizados (${finishedCount})` },
              ].map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setFilter(tab.id as typeof filter)}
                  className={`h-8 px-3 rounded-xl text-[11px] font-extrabold transition ${
                    filter === tab.id
                      ? 'bg-[#B9FC01] text-[#041654] shadow-sm'
                      : 'bg-white/15 hover:bg-white/25 border border-white/25 text-white'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          )}
        </div>

        {sortedTournaments.length === 0 ? (
          <div className="rounded-3xl border-2 border-dashed border-white/35 bg-white/95 dark:bg-[#01228E]/95 p-8 text-center space-y-2 shadow-lg">
            <FutevoleiBall className="w-12 h-12 mx-auto" />
            <p className="font-extrabold text-[#041654] dark:text-white">
              Nenhum torneio criado ainda
            </p>
            <p className="text-xs text-[#0131CD]/75 dark:text-white/75">
              Toque em &ldquo;Novo Torneio&rdquo; para cadastrar as duplas e começar os jogos.
            </p>
          </div>
        ) : visibleTournaments.length === 0 ? (
          <div className="rounded-3xl border border-white/25 bg-white/95 dark:bg-[#01228E]/95 p-7 text-center space-y-2 shadow-lg">
            <p className="font-bold text-sm text-[#041654] dark:text-white">
              {filter === 'active'
                ? 'Nenhum torneio em andamento no momento'
                : 'Nenhum torneio finalizado disponível'}
            </p>
            <button
              type="button"
              onClick={() => setFilter('all')}
              className="text-xs font-extrabold text-[#0131CD] dark:text-[#B9FC01] hover:underline"
            >
              Ver todos os torneios ({sortedTournaments.length})
            </button>
          </div>
        ) : (
          <div className="space-y-3">
            {visibleTournaments.map((t) => {
              const sportName = getSportDisplayName(t.sport);
              const formatName =
                t.format === 'king_of_court' ? 'Rei da Quadra' : 'Vencedores x Perdedores';
              const statusLabel =
                t.status === 'finished'
                  ? 'Finalizado'
                  : t.status === 'setup'
                    ? 'Cadastro'
                    : 'Em jogo';

              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => onOpenTournament(t.id)}
                  className="w-full text-left rounded-2xl bg-white dark:bg-[#01228E] border-2 border-white/90 dark:border-white/15 p-4 shadow-md hover:border-[#B9FC01] dark:hover:border-[#B9FC01] flex items-center justify-between gap-4 active:scale-[0.99] transition"
                >
                  <div className="flex items-center gap-3.5 min-w-0">
                    <div className="w-12 h-12 rounded-2xl bg-[#0131CD]/10 dark:bg-white/10 flex items-center justify-center shrink-0">
                      <Trophy className="w-6 h-6 text-[#0131CD] dark:text-[#B9FC01]" />
                    </div>
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="font-extrabold text-base text-[#041654] dark:text-white truncate">
                          {t.name}
                        </span>
                        <span
                          className={`px-2 py-0.5 rounded-full text-[11px] font-extrabold ${
                            t.status === 'finished'
                              ? 'bg-[#0131CD] text-white dark:bg-white/15 dark:text-white'
                              : 'bg-[#B9FC01] text-[#041654]'
                          }`}
                        >
                          {statusLabel}
                        </span>
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-[#0131CD]/10 dark:bg-white/10 text-[#0131CD] dark:text-white/85">
                          <Lock className="w-2.5 h-2.5" /> Senha
                        </span>
                      </div>
                      <p className="text-xs text-slate-600 dark:text-white/75 mt-0.5 truncate">
                        {sportName} • {formatName} • {t.teams.length} duplas/times •{' '}
                        {formatRemaining24h(t)}
                      </p>
                    </div>
                  </div>
                  <ChevronRight className="w-5 h-5 text-[#0131CD] dark:text-[#B9FC01] shrink-0" />
                </button>
              );
            })}
          </div>
        )}
      </section>

      {showIosInstallHint && (
        <section className="rounded-2xl bg-white dark:bg-[#01228E] border border-white/30 p-4 flex items-start gap-3 shadow-md">
          <Smartphone className="w-5 h-5 text-[#0131CD] dark:text-[#B9FC01] shrink-0 mt-0.5" />
          <div className="text-xs text-[#041654] dark:text-white/90 space-y-1">
            <p className="font-bold">Dica para instalar no iPhone (Safari):</p>
            <p>
              Toque no botão <strong>Compartilhar</strong> e depois em{' '}
              <strong>Adicionar à Tela de Início</strong> para abrir em tela cheia mesmo sem internet.
            </p>
          </div>
        </section>
      )}

      {/* Developer Footer */}
      <footer className="mt-14 sm:mt-16 pt-6 pb-6 flex flex-col items-center text-center gap-2.5">
        <p className="text-[11px] font-medium text-white/80">
          © {new Date().getFullYear()} ArenaPro - Torneios • Todos os direitos reservados.
        </p>
        <div className="flex items-center justify-center gap-2 pt-0.5">
          <p className="text-xs font-medium text-white/85">
            Desenvolvido por
          </p>
          <a
            href={DEVELOPER_INSTAGRAM_URL}
            target="_blank"
            rel="noopener noreferrer"
            aria-label="Instagram do desenvolvedor"
            title="Instagram"
            className="inline-flex items-center justify-center w-7 h-7 rounded-lg bg-gradient-to-tr from-amber-500 via-rose-500 to-purple-600 text-white shadow-sm hover:opacity-90 active:scale-95 transition"
          >
            <svg
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.2"
              strokeLinecap="round"
              strokeLinejoin="round"
              className="w-4 h-4"
              aria-hidden="true"
            >
              <rect width="20" height="20" x="2" y="2" rx="5" ry="5" />
              <path d="M16 11.37A4 4 0 1 1 12.63 8 4 4 0 0 1 16 11.37z" />
              <line x1="17.5" x2="17.51" y1="6.5" y2="6.5" />
            </svg>
          </a>
        </div>
      </footer>
    </main>
  );
}
