import { ArrowLeft, Download, Moon, Sun, Trash2 } from 'lucide-react';
import { FutevoleiBall } from './FutevoleiBall';

interface TopBarProps {
  title: string;
  subtitle?: string;
  onBack?: () => void;
  onDeleteTournament?: () => void;
  theme: 'light' | 'dark';
  onToggleTheme: () => void;
  canInstall?: boolean;
  onInstallClick?: () => void;
}

export function TopBar({
  title,
  subtitle,
  onBack,
  onDeleteTournament,
  theme,
  onToggleTheme,
  canInstall,
  onInstallClick,
}: TopBarProps) {
  return (
    <header className="sticky top-0 z-30 border-b border-[#0131CD]/15 dark:border-white/15 bg-white/95 dark:bg-[#01228E]/95 backdrop-blur-md shadow-sm">
      <div className="max-w-3xl mx-auto px-4 h-16 flex items-center justify-between gap-2">
        <div className="flex items-center gap-3 min-w-0">
          {onBack ? (
            <button
              type="button"
              onClick={onBack}
              aria-label="Voltar"
              className="w-11 h-11 shrink-0 rounded-xl bg-[#0131CD]/10 dark:bg-white/10 hover:bg-[#0131CD]/20 dark:hover:bg-white/20 flex items-center justify-center text-[#0131CD] dark:text-white active:scale-95 transition"
            >
              <ArrowLeft className="w-5 h-5" />
            </button>
          ) : (
            <div className="w-10 h-10 shrink-0 rounded-xl bg-[#0131CD] flex items-center justify-center border border-[#B9FC01]/70 shadow-sm">
              <FutevoleiBall className="w-7 h-7" />
            </div>
          )}
          <div className="min-w-0">
            <h1 className="font-bold text-base sm:text-lg leading-tight truncate text-[#041654] dark:text-white">
              {title}
            </h1>
            {subtitle && (
              <p className="text-xs font-semibold text-[#0131CD]/75 dark:text-white/75 truncate">
                {subtitle}
              </p>
            )}
          </div>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {onDeleteTournament && (
            <button
              type="button"
              onClick={onDeleteTournament}
              title="Excluir torneio"
              aria-label="Excluir torneio"
              className="w-10 h-10 rounded-xl bg-rose-50 dark:bg-rose-950/60 hover:bg-rose-100 dark:hover:bg-rose-900/70 text-rose-600 dark:text-rose-300 border border-rose-200 dark:border-rose-800/60 flex items-center justify-center active:scale-95 transition"
            >
              <Trash2 className="w-4 h-4" />
            </button>
          )}
          {canInstall && onInstallClick && (
            <button
              type="button"
              onClick={onInstallClick}
              className="h-10 px-3 rounded-xl bg-[#B9FC01] hover:brightness-95 text-[#041654] text-xs font-extrabold flex items-center gap-1.5 shadow-sm active:scale-95 transition"
            >
              <Download className="w-4 h-4" />
              <span className="hidden sm:inline">Instalar</span>
            </button>
          )}
          <button
            type="button"
            onClick={onToggleTheme}
            aria-label="Alternar tema claro ou escuro"
            title="Alternar tema"
            className="w-10 h-10 rounded-xl bg-[#0131CD]/10 dark:bg-white/10 text-[#0131CD] dark:text-[#B9FC01] flex items-center justify-center active:scale-95 transition"
          >
            {theme === 'dark' ? <Sun className="w-5 h-5 text-[#B9FC01]" /> : <Moon className="w-5 h-5" />}
          </button>
        </div>
      </div>
    </header>
  );
}
