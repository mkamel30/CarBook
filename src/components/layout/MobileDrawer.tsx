'use client';

import React from 'react';
import { X, FileText, BookOpen, Bell, Settings, Database, LogOut, User, Globe } from 'lucide-react';
import { useTranslation } from '@/i18n/context';
import { useOverlayRegistration } from '@/components/ui/useOverlayRegistration';
import { Menu, MenuItem } from '@/components/ui/Menu';
import { GoogleIcon } from '@/components/ui/GoogleIcon';

export interface MobileDrawerProps {
  open: boolean;
  onClose: () => void;
  activeTab: string;
  onSelectTab: (tab: string) => void;
  currentUser?: { id: string; email: string; name: string; picture: string | null } | null;
  onLoginGoogle?: () => void;
  onLogout?: () => void;
  urgentCount?: number;
}

const GROUP_LABEL = 'px-1 pb-1.5 text-xs font-bold text-slate-500';
const ROW =
  'flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-sm text-slate-200 border border-slate-800 bg-slate-900/70 active:scale-[0.99] transition text-start';
const ROW_ICON =
  'grid h-8 w-8 shrink-0 place-items-center rounded-lg border border-slate-700 bg-slate-950 text-amber-400';

/**
 * The grouped long-tail sheet: everything that is not one of the four bottom-nav
 * destinations, in divider-separated groups. Language and account stay on the
 * shared Menu primitive so every surface keeps one pattern. Registers on the LIFO
 * overlay stack, so Android hardware Back closes the drawer before anything
 * underneath it.
 */
export const MobileDrawer: React.FC<MobileDrawerProps> = ({
  open,
  onClose,
  activeTab,
  onSelectTab,
  currentUser,
  onLoginGoogle,
  onLogout,
  urgentCount = 0,
}) => {
  const { t, lang, setLang, languages } = useTranslation();
  useOverlayRegistration(open, onClose);

  if (!open) return null;

  const go = (tab: string) => {
    onSelectTab(tab);
    onClose();
  };

  const row = (tab: string, icon: React.ReactNode, label: string, badge?: number) => (
    <button
      onClick={() => go(tab)}
      className={`${ROW} ${activeTab === tab ? 'border-amber-500/40 text-amber-400' : ''}`}
    >
      <span className={ROW_ICON}>{icon}</span>
      <span className="min-w-0 flex-1 truncate">{label}</span>
      {badge ? (
        <span className="shrink-0 rounded-full bg-rose-500 px-1.5 py-0.5 text-xs font-bold text-white">{badge}</span>
      ) : null}
    </button>
  );

  const currentLangName = (languages || []).find((l: { code: string; name: string }) => l.code === lang)?.name || '';

  return (
    <div
      className="md:hidden fixed inset-0 z-40 print:hidden"
      role="dialog"
      aria-modal="true"
      aria-label={t('drawer_title')}
    >
      <button
        aria-label={t('drawer_close_aria')}
        onClick={onClose}
        className="absolute inset-0 bg-black/60 backdrop-blur-sm"
      />
      <div className="absolute inset-x-0 bottom-0 max-h-[80vh] overflow-y-auto rounded-t-3xl border-t border-slate-800 bg-slate-950 p-4 pb-[max(1rem,env(safe-area-inset-bottom))] shadow-2xl animate-in slide-in-from-bottom-4 duration-200">
        <div className="mb-3 flex items-center justify-between">
          <h2 className="text-base font-bold text-slate-100">{t('drawer_title')}</h2>
          <button
            onClick={onClose}
            aria-label={t('drawer_close_aria')}
            className="rounded-full border border-slate-700 bg-slate-900 p-1.5 text-slate-300 active:scale-95 transition"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="space-y-4">
          <section className="space-y-1.5 border-b border-slate-800 pb-4">
            <div className={GROUP_LABEL}>{t('drawer_group_navigation')}</div>
            {row('report', <FileText className="w-4 h-4" />, t('nav_report'))}
            {row('manual', <BookOpen className="w-4 h-4" />, t('nav_manual'))}
            {row('alerts', <Bell className="w-4 h-4" />, t('nav_alerts'), urgentCount)}
          </section>

          <section className="space-y-1.5 border-b border-slate-800 pb-4">
            <div className={GROUP_LABEL}>{t('drawer_group_preferences')}</div>
            {row('settings', <Settings className="w-4 h-4" />, t('nav_settings'))}
            {row('settings', <Database className="w-4 h-4" />, t('drawer_backup'))}
            <Menu
              triggerLabel={t('lang_menu_title')}
              ariaLabel={t('aria_language_menu')}
              title={t('lang_menu_title')}
              hint={t('lang_menu_hint')}
              align="start"
              drop="up"
              containerClassName="w-full"
              triggerClassName={`${ROW} justify-between`}
              triggerContent={
                <>
                  <span className={ROW_ICON}>
                    <Globe className="w-4 h-4" />
                  </span>
                  <span className="min-w-0 flex-1 truncate">{t('lang_menu_title')}</span>
                  <span className="shrink-0 text-xs font-bold text-amber-400">{currentLangName}</span>
                </>
              }
            >
              {languages.map((l: { code: string; name: string }) => (
                <MenuItem
                  key={l.code}
                  selected={l.code === lang}
                  onClick={() => {
                    setLang(l.code);
                    onClose();
                  }}
                >
                  {l.name}
                </MenuItem>
              ))}
            </Menu>
          </section>

          <section className="space-y-1.5">
            <div className={GROUP_LABEL}>{t('drawer_group_account')}</div>
            <Menu
              triggerLabel={t('aria_open_menu')}
              ariaLabel={t('nav_account')}
              title={t('nav_account')}
              align="start"
              drop="up"
              containerClassName="w-full"
              triggerClassName={ROW}
              triggerContent={
                <>
                  <span className="h-8 w-8 shrink-0 overflow-hidden rounded-full bg-amber-500/20">
                    {currentUser?.picture ? (
                      <img src={currentUser.picture} alt={currentUser.name} className="h-8 w-8 rounded-full object-cover" />
                    ) : (
                      <span className="grid h-8 w-8 place-items-center rounded-full bg-amber-500/20 text-sm font-bold text-amber-400">
                        {currentUser ? currentUser.name.charAt(0).toUpperCase() : <User className="w-4 h-4" />}
                      </span>
                    )}
                  </span>
                  <span className="min-w-0 flex-1 truncate">
                    {currentUser ? currentUser.name : t('btn_login_google')}
                  </span>
                </>
              }
            >
              {currentUser ? (
                <>
                  <MenuItem icon={<User className="w-3.5 h-3.5 text-amber-400" />}>
                    {t('menu_signed_in_as', { name: currentUser.name })}
                  </MenuItem>
                  <MenuItem danger icon={<LogOut className="w-3.5 h-3.5" />} onClick={() => onLogout?.()}>
                    {t('set_sign_out')}
                  </MenuItem>
                </>
              ) : (
                <MenuItem icon={<GoogleIcon className="w-3.5 h-3.5" />} onClick={() => onLoginGoogle?.()}>
                  {t('btn_login_google')}
                </MenuItem>
              )}
            </Menu>
          </section>
        </div>
      </div>
    </div>
  );
};
