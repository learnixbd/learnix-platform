import React, { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowUpRight, ChevronRight, GraduationCap, Menu, Moon, Plus, RefreshCw, Search, Sun, UploadCloud, X, Zap } from 'lucide-react';
import { useLearnixTheme } from '../lib/theme';
import './AdminWorkspace.css';

export type WorkspaceTab = 'analytics' | 'courses' | 'creators' | 'r2-upload' | 'exams' | 'coupons' | 'students' | 'platform-settings' | 'app-updates';
interface NavItem { id: WorkspaceTab; label: string; group: 'workspace' | 'growth'; icon: React.FC<{ className?: string }>; count?: number }
interface Props {
  children: React.ReactNode;
  activeTab: WorkspaceTab;
  onTabChange: (tab: WorkspaceTab) => void;
  navItems: NavItem[];
  isDark: boolean;
  userName: string;
  refreshing: boolean;
  onRefresh: () => void;
  onUpload: () => void;
  onCreateCourse: () => void;
  onPurgeCache: () => void;
  purgingCache: boolean;
  storage: { usedGb: number; limitGb: number; usedPercent: number } | null;
  isVideoManager?: boolean;
}
const headings: Record<WorkspaceTab, [string, string]> = {
  analytics: ['Workspace overview', 'A clear view of your learning platform, all in one place.'],
  courses: ['Your course library', 'Build your curriculum and keep every lesson organised.'],
  creators: ['Teachers & creators', 'The people and platforms behind every great lesson.'],
  'r2-upload': ['Video workspace', 'Upload lessons, assign teachers, and manage your media.'],
  exams: ['Exams & assessments', 'Create meaningful assessments and manage your question bank.'],
  coupons: ['Offers & coupons', 'Manage offers that help more students start learning.'],
  students: ['Your student community', 'Find students and manage their course access.'],
  'platform-settings': ['Platform settings', 'Manage payments and the features available to your students.'],
  'app-updates': ['App releases & links', 'Keep your app releases and community links up to date.'],
};
export const AdminWorkspace: React.FC<Props> = (props) => {
  const { children, activeTab, onTabChange, navItems, isDark, userName, refreshing, onRefresh, onUpload, onCreateCourse, onPurgeCache, purgingCache, storage, isVideoManager = false } = props;
  const [, toggleTheme] = useLearnixTheme();
  const [menuOpen, setMenuOpen] = useState(false);
  const [search, setSearch] = useState('');
  const menuTrigger = useRef<HTMLButtonElement>(null);
  const drawer = useRef<HTMLDivElement>(null);
  const [title, description] = headings[activeTab];
  const initials = userName.trim().split(/\s+/).slice(0, 2).map((word) => word[0]).join('') || 'A';
  useEffect(() => {
    if (!menuOpen) return;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const trigger = menuTrigger.current;
    drawer.current?.querySelector<HTMLButtonElement>('button')?.focus();
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setMenuOpen(false);
      if (event.key !== 'Tab' || !drawer.current) return;
      const items = Array.from(drawer.current.querySelectorAll<HTMLElement>('button:not(:disabled), a[href], input'));
      const first = items[0], last = items[items.length - 1];
      if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last?.focus(); }
      else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus(); }
    };
    const desktop = window.matchMedia('(min-width: 1024px)');
    const onResize = () => { if (desktop.matches) setMenuOpen(false); };
    document.addEventListener('keydown', onKeyDown);
    desktop.addEventListener('change', onResize);
    return () => {
      document.body.style.overflow = previousOverflow;
      document.removeEventListener('keydown', onKeyDown);
      desktop.removeEventListener('change', onResize);
      trigger?.focus();
    };
  }, [menuOpen]);
  const navigate = (tab: WorkspaceTab) => { onTabChange(tab); setMenuOpen(false); setSearch(''); };
  const sidebar = (mobile: boolean) => (
    <>
      <div className="aw-brand">
        <span className="aw-brand-icon"><GraduationCap size={24} /></span>
        <div><strong>Learnix<span>.</span></strong><small>{isVideoManager ? 'VIDEO WORKSPACE' : 'ADMINISTRATION'}</small></div>
        {mobile && <button className="aw-drawer-close" aria-label="Close navigation" onClick={() => setMenuOpen(false)}><X size={20} /></button>}
      </div>
      {!isVideoManager && (
        <label className="aw-search"><Search size={16} /><input aria-label="Find an admin section" placeholder="Find a section..." value={search} onChange={(event) => setSearch(event.target.value)} /></label>
      )}
      <nav aria-label={mobile ? 'Mobile admin sections' : 'Admin sections'} className="aw-nav">
        {(['workspace', 'growth'] as const).map((group) => {
          const groupItems = navItems.filter((item) => item.group === group && item.label.toLowerCase().includes(search.trim().toLowerCase()));
          if (isVideoManager && groupItems.length === 0) return null;
          return (
            <div key={group} className="aw-nav-group">
              <p>{group === 'workspace' ? 'WORKSPACE' : 'MANAGEMENT'}</p>
              {groupItems.map((item) => {
                const Icon = item.icon;
                return <button key={item.id} onClick={() => navigate(item.id)} aria-current={activeTab === item.id ? 'page' : undefined} className={'aw-nav-item' + (activeTab === item.id ? ' is-active' : '')}><Icon className="aw-nav-icon" /><span>{item.label}</span>{typeof item.count === 'number' && <b>{item.count}</b>}</button>;
              })}
            </div>
          );
        })}
        {search && !navItems.some((item) => item.label.toLowerCase().includes(search.trim().toLowerCase())) && <p className="aw-no-results">No matching sections.</p>}
      </nav>
      <div className="aw-sidebar-bottom">
        {!isVideoManager && (
          <button className="aw-create" onClick={() => { onCreateCourse(); setMenuOpen(false); }}><Plus size={17} /> Create a course</button>
        )}
        {!isVideoManager && storage && <div className="aw-storage"><div><span>Media storage</span><b>{Math.max(0, storage.usedPercent).toFixed(0)}%</b></div><progress value={Math.min(100, Math.max(0, storage.usedPercent))} max={100} aria-label="Media storage used" /><small>{storage.usedGb.toFixed(2)} of {storage.limitGb.toFixed(1)} GB used</small></div>}
        {!isVideoManager && (
          <button className="aw-utility" onClick={onPurgeCache} disabled={purgingCache}><Zap size={15} />{purgingCache ? 'Refreshing catalog...' : 'Refresh catalog cache'}</button>
        )}
        <Link className="aw-utility" to="/">View website <ArrowUpRight size={15} /></Link>
      </div>
    </>
  );
  return (
    <div className={'admin-workspace' + (isDark ? ' aw-dark' : '')} style={{ colorScheme: isDark ? 'dark' : 'light' }}>
      <aside className="aw-sidebar">{sidebar(false)}</aside>
      {menuOpen && <div className="aw-mobile-overlay"><button className="aw-backdrop" aria-label="Close navigation" onClick={() => setMenuOpen(false)} /><div className="aw-mobile-drawer" ref={drawer} role="dialog" aria-modal="true" aria-label="Admin navigation">{sidebar(true)}</div></div>}
      <div className="aw-main">
        <header className="aw-topbar">
          <div className="aw-breadcrumb"><button ref={menuTrigger} className="aw-icon-button aw-menu" onClick={() => setMenuOpen(true)} aria-label="Open navigation" aria-expanded={menuOpen}><Menu size={20} /></button><span>{isVideoManager ? 'Video Manage' : 'Administration'}</span><ChevronRight size={14} /><strong>{navItems.find((item) => item.id === activeTab)?.label}</strong></div>
          <div className="aw-actions"><button className="aw-icon-button" onClick={toggleTheme} aria-label={isDark ? 'Switch to light theme' : 'Switch to dark theme'}>{isDark ? <Sun size={18} /> : <Moon size={18} />}</button><button className="aw-sync" onClick={onRefresh} disabled={refreshing} aria-label="Sync admin data"><RefreshCw size={16} className={refreshing ? 'animate-spin' : ''} /><span>{refreshing ? 'Syncing...' : 'Sync data'}</span></button><button className="aw-upload" onClick={onUpload} aria-label="Upload video"><UploadCloud size={17} /><span>Upload video</span></button><div className="aw-account" title={userName}><span>{initials}</span><div><strong>{userName}</strong><small>{isVideoManager ? 'Video Uploader' : 'Administrator'}</small></div></div></div>
        </header>
        <div className="aw-page-heading"><div><p>YOUR LEARNING WORKSPACE</p><h1>{title}</h1><span>{isVideoManager ? 'Upload new lecture videos and edit or delete only the videos uploaded from your ID.' : description}</span></div><span className="aw-section-number">{String(Math.max(1, navItems.findIndex((item) => item.id === activeTab) + 1)).padStart(2, '0')}<span> / {String(Math.max(1, navItems.length)).padStart(2, '0')}</span></span></div>
        <div className="aw-content">{children}</div>
        <footer className="aw-footer"><span>{isVideoManager ? 'Learnix video workspace' : 'Learnix administration'}</span><span>Made for better learning.</span></footer>
      </div>
    </div>
  );
};
