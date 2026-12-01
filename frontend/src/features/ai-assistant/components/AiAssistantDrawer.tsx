import { formatDateTime } from '@/shared/utils/formatters';
import { useEffect, useMemo, useRef, useState } from 'react';
import type { PointerEvent as ReactPointerEvent } from 'react';
import { ArrowUpRight, History, Maximize2, Minimize2, Plus, RotateCcw, Send, Sparkles, Trash2, X } from 'lucide-react';
import { useLocation } from 'react-router-dom';
import sophiyaAvatar from '@/assets/sophiya-avatar.jpg';
import { useAuth } from '@/core/auth/auth-context';
import { useBranch } from '@/core/branch/branch-context';
import { usePermissions } from '@/core/permissions/permission-context';
import { useTenant } from '@/core/tenant/tenant-context';
import type { TenantModule } from '@/core/tenant/tenantEntitlements';
import { useAiAssistant } from '../hooks/useAiAssistant';
import { AssistantResponse } from './AssistantResponse';

type Suggestion = { question: string; module?: TenantModule; permissions: string[]; tenantAdminOnly?: boolean };
const SUGGESTIONS: Suggestion[] = [
  { question: 'Show posted invoice face amounts this month by currency.', module: 'sales', permissions: ['sales.view'] },
  { question: 'Show stock balances and reorder levels.', module: 'inventory', permissions: ['inventory.stock.view'] },
  { question: 'Show warehouses in my branch.', module: 'inventory', permissions: ['inventory.warehouses.view'] },
  { question: 'Show overdue invoices.', module: 'sales', permissions: ['sales.view'] },
  { question: 'Give me customer names and details.', module: 'customers', permissions: ['customers.view'] },
  { question: 'How many suppliers do we have?', module: 'suppliers', permissions: ['suppliers.suppliers.view'] },
  { question: 'Give me supplier names and details.', module: 'suppliers', permissions: ['suppliers.suppliers.view'] },
  { question: 'Show employee names and designations.', module: 'hr', permissions: ['hr.employees.view'] },
  { question: 'What are the latest purchase orders?', module: 'purchases', permissions: ['purchase.view'] },
  { question: "Show this month's expenses.", module: 'finance', permissions: ['finance.expenses.view'] },
];

const PLATFORM_SUGGESTIONS = [
  'Explain how Quick ERP subscriptions work.',
  'How many active companies are there?',
  'Show companies with expired subscriptions.',
  'What subscription plan names are configured?',
  'Show current user and branch usage by company.',
];

type LauncherDrag = {
  originY: number;
  pointerId: number;
  startY: number;
  moved: boolean;
};

const LAUNCHER_SIZE = 56;
const LAUNCHER_EDGE_GAP = 16;
const DEFAULT_DRAWER_WIDTH = 580;
const MIN_DRAWER_WIDTH = 380;
const DRAWER_WIDTH_STORAGE_KEY = 'vyro_sophiya_drawer_width';

function clampDrawerWidth(width: number) {
  if (typeof window === 'undefined') return DEFAULT_DRAWER_WIDTH;
  const maxWidth = Math.max(MIN_DRAWER_WIDTH + 40, window.innerWidth - 72);
  return Math.min(Math.max(MIN_DRAWER_WIDTH, width), maxWidth);
}

function readStoredDrawerWidth() {
  if (typeof window === 'undefined') return DEFAULT_DRAWER_WIDTH;
  const raw = window.localStorage.getItem(DRAWER_WIDTH_STORAGE_KEY);
  const parsed = raw ? Number(raw) : NaN;
  return Number.isFinite(parsed) && parsed >= MIN_DRAWER_WIDTH ? clampDrawerWidth(parsed) : DEFAULT_DRAWER_WIDTH;
}

function clampLauncherY(position: number) {
  return Math.min(Math.max(LAUNCHER_EDGE_GAP, position), Math.max(LAUNCHER_EDGE_GAP, window.innerHeight - LAUNCHER_SIZE - LAUNCHER_EDGE_GAP));
}

function defaultLauncherY() {
  return clampLauncherY(window.innerHeight - LAUNCHER_SIZE - 24);
}

export function AiAssistantDrawer() {
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState('');
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [drawerWidth, setDrawerWidth] = useState<number>(readStoredDrawerWidth);
  const [isResizing, setIsResizing] = useState(false);
  const resizeDragRef = useRef<{ pointerId: number; startX: number; startWidth: number } | null>(null);
  const { pathname } = useLocation();
  const { user } = useAuth();
  const { branchId } = useBranch();
  const { currentTenant } = useTenant();
  const { hasAnyPermission, permissions } = usePermissions();
  const scopeKey = [user?.tenantId, user?.id, user?.roleId, branchId,
    permissions.slice().sort().join(','), currentTenant?.entitlements.enabledModules.slice().sort().join(',')].join('|');
  const { messages, conversationId, isLoading, error, send, retry, clear, newConversation,
    openConversation, deleteConversation, history, isHistoryOpen, setHistoryOpen,
    hasOlderMessages, isLoadingOlder, loadEarlier } = useAiAssistant(branchId, scopeKey);
  const scrollRef = useRef<HTMLDivElement>(null);
  const preserveScroll = useRef<{ height: number; top: number } | null>(null);
  const drawerRef = useRef<HTMLElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const dragRef = useRef<LauncherDrag | null>(null);
  const suppressLauncherClickRef = useRef(false);
  const [launcherY, setLauncherY] = useState<number | null>(null);

  const suggestions = useMemo(() => user?.isSuperAdmin
    ? PLATFORM_SUGGESTIONS.map((question) => ({ question }))
    : SUGGESTIONS.filter((item) =>
      (!item.tenantAdminOnly || user?.roleId === 'role-001')
      && (!item.module || currentTenant?.entitlements.enabledModules.includes(item.module))
      && hasAnyPermission(item.permissions),
    ).sort((a, b) => Number(b.module && pathname.includes(`/${b.module}`))
      - Number(a.module && pathname.includes(`/${a.module}`))).slice(0, 8),
    [currentTenant, hasAnyPermission, pathname, user?.isSuperAdmin, user?.roleId]);

  useEffect(() => { drawerRef.current?.toggleAttribute('inert', !open); }, [open]);
  useEffect(() => { if (open) inputRef.current?.focus(); }, [open]);
  useEffect(() => {
    if (!open) return;
    const onEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') { setOpen(false); return; }
      if (event.key !== 'Tab' || !drawerRef.current) return;
      const controls = [...drawerRef.current.querySelectorAll<HTMLElement>('button:not(:disabled), textarea:not(:disabled), a[href], input:not(:disabled)')]
        .filter(item => item.getClientRects().length > 0);
      if (!controls.length) return;
      const first = controls[0], last = controls[controls.length - 1];
      if (event.shiftKey && (document.activeElement === first || !drawerRef.current.contains(document.activeElement))) {
        event.preventDefault(); last.focus();
      } else if (!event.shiftKey && (document.activeElement === last || !drawerRef.current.contains(document.activeElement))) {
        event.preventDefault(); first.focus();
      }
    };
    window.addEventListener('keydown', onEscape);
    return () => window.removeEventListener('keydown', onEscape);
  }, [open]);

  useEffect(() => {
    const pane = scrollRef.current;
    if (!pane) return;
    if (preserveScroll.current) {
      pane.scrollTop = pane.scrollHeight - preserveScroll.current.height + preserveScroll.current.top;
      preserveScroll.current = null;
    } else pane.scrollTo({ top: pane.scrollHeight, behavior: 'smooth' });
  }, [messages, isLoading]);

  useEffect(() => {
    setLauncherY(defaultLauncherY());
    dragRef.current = null;
  }, [pathname]);

  useEffect(() => {
    const keepLauncherVisible = () => {
      setLauncherY((current) => current === null ? defaultLauncherY() : clampLauncherY(current));
      setDrawerWidth((current) => clampDrawerWidth(current));
    };
    window.addEventListener('resize', keepLauncherVisible);
    return () => window.removeEventListener('resize', keepLauncherVisible);
  }, []);

  const startDrawerResize = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.button !== 0 || isFullscreen) return;
    event.preventDefault();
    resizeDragRef.current = { pointerId: event.pointerId, startX: event.clientX, startWidth: drawerWidth };
    setIsResizing(true);
    event.currentTarget.setPointerCapture(event.pointerId);
  };

  const moveDrawerResize = (event: ReactPointerEvent<HTMLDivElement>) => {
    const drag = resizeDragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    const nextWidth = clampDrawerWidth(drag.startWidth + (drag.startX - event.clientX));
    setDrawerWidth(nextWidth);
  };

  const finishDrawerResize = (event: ReactPointerEvent<HTMLDivElement>) => {
    const drag = resizeDragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
    const finalWidth = clampDrawerWidth(drag.startWidth + (drag.startX - event.clientX));
    setDrawerWidth(finalWidth);
    window.localStorage.setItem(DRAWER_WIDTH_STORAGE_KEY, String(Math.round(finalWidth)));
    resizeDragRef.current = null;
    setIsResizing(false);
  };

  const resetDrawerWidth = () => {
    const next = clampDrawerWidth(DEFAULT_DRAWER_WIDTH);
    setDrawerWidth(next);
    window.localStorage.setItem(DRAWER_WIDTH_STORAGE_KEY, String(Math.round(next)));
  };

  const startLauncherDrag = (event: ReactPointerEvent<HTMLButtonElement>) => {
    if (event.button !== 0) return;
    const rect = event.currentTarget.getBoundingClientRect();
    dragRef.current = { originY: launcherY ?? rect.top, pointerId: event.pointerId, startY: event.clientY, moved: false };
    event.currentTarget.setPointerCapture(event.pointerId);
  };

  const moveLauncher = (event: ReactPointerEvent<HTMLButtonElement>) => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    const deltaY = event.clientY - drag.startY;
    if (!drag.moved && Math.abs(deltaY) < 4) return;
    drag.moved = true;
    setLauncherY(clampLauncherY(drag.originY + deltaY));
  };

  const finishLauncherDrag = (event: ReactPointerEvent<HTMLButtonElement>) => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
    suppressLauncherClickRef.current = drag.moved;
    if (drag.moved) window.setTimeout(() => { suppressLauncherClickRef.current = false; }, 0);
    if (drag.moved) setLauncherY(clampLauncherY(drag.originY + event.clientY - drag.startY));
    dragRef.current = null;
  };

  useEffect(() => {
    const el = inputRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 128)}px`;
  }, [draft]);

  const submit = () => {
    const question = draft.trim();
    if (!question || isLoading) return;
    setDraft('');
    if (inputRef.current) inputRef.current.style.height = 'auto';
    void send(question);
  };

  return (
    <>
      <button
        type="button"
        onClick={() => {
          if (suppressLauncherClickRef.current) { suppressLauncherClickRef.current = false; return; }
          setOpen(true);
        }}
        onPointerDown={startLauncherDrag}
        onPointerMove={moveLauncher}
        onPointerUp={finishLauncherDrag}
        onPointerCancel={finishLauncherDrag}
        style={launcherY !== null ? { top: launcherY } : undefined}
        className={`group fixed right-6 z-40 flex h-14 w-14 touch-none cursor-pointer items-center justify-center rounded-full bg-white p-0.5 shadow-xl shadow-blue-900/20 ring-2 ring-blue-600/80 transition-all duration-200 hover:scale-105 hover:ring-blue-600 focus:outline-none focus:ring-4 focus:ring-blue-200 active:cursor-grabbing ${launcherY === null ? 'bottom-6' : ''} ${open ? 'pointer-events-none scale-90 opacity-0' : 'opacity-100'}`}
        disabled={open}
        aria-hidden={open}
        aria-label="Open Sophiya AI Assistant"
        title="Ask Sophiya · drag up or down"
      >
        <img
          src={sophiyaAvatar}
          alt="Sophiya"
          draggable={false}
          className="h-full w-full rounded-full object-cover object-top"
        />
        <span className="absolute -bottom-0.5 -right-0.5 h-3.5 w-3.5 rounded-full border-2 border-white bg-emerald-500 shadow-sm" aria-hidden="true" />
      </button>

      {open && <div className="fixed inset-0 z-40 bg-slate-950/30 backdrop-blur-[1px] sm:bg-slate-950/10" onClick={() => setOpen(false)} aria-hidden="true" />}
      <aside
        ref={drawerRef}
        style={!isFullscreen ? { width: `min(100vw, ${drawerWidth}px)` } : undefined}
        className={`fixed z-50 flex flex-col bg-white shadow-2xl shadow-slate-900/15 ${isResizing ? 'select-none transition-none' : 'transition-[transform,width] duration-200 motion-reduce:transition-none'} ${isFullscreen ? 'inset-0 w-full max-w-none border-l-0' : 'inset-y-0 right-0 max-w-full border-l border-slate-200/90'} ${open ? 'translate-x-0' : 'translate-x-full'}`}
        role="dialog"
        aria-modal={open}
        aria-hidden={!open}
        aria-label="Sophiya AI Assistant"
      >
        {!isFullscreen && (
          <div
            role="separator"
            aria-orientation="vertical"
            aria-label="Resize assistant panel"
            title="Drag to resize · double-click to reset"
            onPointerDown={startDrawerResize}
            onPointerMove={moveDrawerResize}
            onPointerUp={finishDrawerResize}
            onPointerCancel={finishDrawerResize}
            onDoubleClick={resetDrawerWidth}
            className={`group/resize absolute inset-y-0 -left-1 z-20 hidden w-2.5 cursor-ew-resize touch-none sm:block`}
          >
            <div className={`mx-auto h-full w-1 transition-colors ${isResizing ? 'bg-blue-600' : 'bg-transparent group-hover/resize:bg-blue-400/70'}`} />
          </div>
        )}
        <header className="flex items-center justify-between border-b border-slate-200/80 bg-white/95 px-5 py-3.5 backdrop-blur-md">
          <div className="flex min-w-0 items-center gap-3.5">
            <div className="relative h-11 w-11 shrink-0 rounded-full p-0.5 ring-2 ring-blue-500/25">
              <img
                src={sophiyaAvatar}
                alt="Sophiya avatar"
                className="h-full w-full rounded-full object-cover object-top"
              />
              <span className="absolute bottom-0 right-0 h-3 w-3 rounded-full border-2 border-white bg-emerald-500" aria-hidden="true" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <h2 className="text-base font-semibold tracking-tight text-slate-900">Sophiya</h2>
                <span className="inline-flex items-center gap-1 rounded-full border border-blue-200/80 bg-blue-50 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-blue-700">
                  <Sparkles className="h-2.5 w-2.5" />
                  AI
                </span>
              </div>
              <p className="max-w-52 truncate text-xs text-slate-500">
                {isHistoryOpen ? 'Recent conversations' : conversationId ? 'Active session' : 'VYRO ERP Assistant'}
                {branchId ? ` · ${branchId}` : ''}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => setHistoryOpen(!isHistoryOpen)}
              title="Conversation history"
              className={`rounded-xl p-2 transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 ${isHistoryOpen ? 'bg-blue-50 text-blue-700' : 'text-slate-500 hover:bg-slate-100 hover:text-slate-700'}`}
              aria-label="Conversation history"
              aria-pressed={isHistoryOpen}
            >
              <History className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={newConversation}
              title="New conversation"
              className="rounded-xl p-2 text-slate-500 transition hover:bg-slate-100 hover:text-slate-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
              aria-label="New conversation"
            >
              <Plus className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={() => void clear()}
              disabled={isLoading || !conversationId}
              title="Delete current conversation"
              className="rounded-xl p-2 text-slate-500 transition hover:bg-red-50 hover:text-red-600 disabled:opacity-35 disabled:hover:bg-transparent disabled:hover:text-slate-500"
              aria-label="Delete current conversation"
            >
              <Trash2 className="h-4 w-4" />
            </button>
            <div className="mx-1 h-5 w-px bg-slate-200" aria-hidden="true" />
            <button
              type="button"
              onClick={() => setIsFullscreen((prev) => !prev)}
              title={isFullscreen ? 'Exit full screen' : 'Full screen'}
              className={`rounded-xl p-2 transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 ${isFullscreen ? 'bg-blue-50 text-blue-700' : 'text-slate-500 hover:bg-slate-100 hover:text-slate-700'}`}
              aria-label={isFullscreen ? 'Exit full screen' : 'Full screen'}
              aria-pressed={isFullscreen}
            >
              {isFullscreen ? <Minimize2 className="h-4 w-4" /> : <Maximize2 className="h-4 w-4" />}
            </button>
            <button
              type="button"
              onClick={() => setOpen(false)}
              title="Close assistant"
              className="rounded-xl p-2 text-slate-500 transition hover:bg-slate-100 hover:text-slate-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
              aria-label="Close Sophiya AI Assistant"
            >
              <X className="h-5 w-5" />
            </button>
          </div>
        </header>

        <div ref={scrollRef} className="flex-1 overflow-y-auto bg-gradient-to-b from-slate-50/90 to-slate-100/60 px-4 py-5 sm:px-5" aria-live="polite">
          <div className={`space-y-4 ${isFullscreen ? 'mx-auto w-full max-w-4xl' : ''}`}>
          {isHistoryOpen && (
            <section aria-label="Recent conversations" className="space-y-2.5">
              <div className="flex items-center justify-between px-1">
                <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-400">Saved Conversations</h3>
                {history.data && history.data.length > 0 && (
                  <span className="text-xs text-slate-400">{history.data.length} total</span>
                )}
              </div>
              {history.isLoading && (
                <div className="rounded-2xl border border-slate-200/80 bg-white p-4 text-sm text-slate-500 shadow-sm">
                  Loading conversations…
                </div>
              )}
              {history.isError && (
                <div className="rounded-2xl border border-red-200 bg-red-50/70 p-4 text-sm text-red-700">
                  <button type="button" onClick={() => void history.refetch()} className="font-medium underline">
                    Could not load conversations. Retry
                  </button>
                </div>
              )}
              {history.data?.length === 0 && (
                <div className="rounded-2xl border border-dashed border-slate-200 bg-white/80 p-6 text-center text-sm text-slate-500">
                  No conversations in this access scope yet.
                </div>
              )}
              {history.data?.map((item) => {
                const isActive = item.id === conversationId;
                return (
                  <div
                    key={item.id}
                    className={`group flex items-center gap-2 rounded-2xl border p-2 transition ${isActive ? 'border-blue-300 bg-blue-50/60 shadow-sm' : 'border-slate-200/80 bg-white hover:border-blue-200 hover:shadow-sm'}`}
                  >
                    <button
                      type="button"
                      onClick={() => void openConversation(item.id)}
                      className="min-w-0 flex-1 rounded-xl px-2.5 py-1.5 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
                      aria-current={isActive ? 'page' : undefined}
                    >
                      <span className={`block truncate text-sm font-medium ${isActive ? 'text-blue-900' : 'text-slate-800'}`}>
                        {item.title}
                      </span>
                      <span className="mt-0.5 block text-[11px] text-slate-500">
                        {formatDateTime(item.updatedAt)}
                      </span>
                    </button>
                    <button
                      type="button"
                      onClick={() => void deleteConversation(item.id)}
                      className="rounded-xl p-2 text-slate-400 transition hover:bg-red-50 hover:text-red-600"
                      aria-label={`Delete ${item.title}`}
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                );
              })}
            </section>
          )}

          {!isHistoryOpen && (
            <>
              {hasOlderMessages && (
                <button
                  type="button"
                  onClick={() => {
                    if (scrollRef.current) preserveScroll.current = { height: scrollRef.current.scrollHeight, top: scrollRef.current.scrollTop };
                    void loadEarlier();
                  }}
                  disabled={isLoadingOlder}
                  className="mx-auto block rounded-full border border-slate-200 bg-white px-4 py-1.5 text-xs font-medium text-blue-700 shadow-sm transition hover:border-blue-300 hover:bg-blue-50 disabled:opacity-50"
                >
                  {isLoadingOlder ? 'Loading earlier messages…' : 'Load earlier messages'}
                </button>
              )}

              {messages.length === 0 && (
                <div className="space-y-4">
                  <div className="relative overflow-hidden rounded-2xl border border-blue-200/60 bg-gradient-to-br from-blue-50/90 via-white to-slate-50 p-5 shadow-sm">
                    <div className="flex items-center gap-4">
                      <div className="relative h-14 w-14 shrink-0 rounded-2xl p-0.5 shadow-md shadow-blue-900/10 ring-2 ring-blue-500/30">
                        <img
                          src={sophiyaAvatar}
                          alt="Sophiya"
                          className="h-full w-full rounded-[14px] object-cover object-top"
                        />
                        <span className="absolute -bottom-1 -right-1 h-3.5 w-3.5 rounded-full border-2 border-white bg-emerald-500" aria-hidden="true" />
                      </div>
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <h3 className="text-base font-semibold text-slate-900">Hi, I&apos;m Sophiya</h3>
                          <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-semibold text-emerald-700">Online</span>
                        </div>
                        <p className="mt-1 text-xs leading-5 text-slate-600">
                          Your VYRO ERP intelligence assistant. Ask about live metrics, records, or platform insights.
                        </p>
                      </div>
                    </div>
                  </div>

                  {suggestions.length > 0 && (
                    <div className="rounded-2xl border border-slate-200/80 bg-white p-4 shadow-sm">
                      <div className="mb-3 flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-slate-500">
                        <Sparkles className="h-3.5 w-3.5 text-blue-600" />
                        Suggested Prompts
                      </div>
                      <div className="grid gap-2">
                        {suggestions.map((item) => (
                          <button
                            key={item.question}
                            type="button"
                            onClick={() => void send(item.question)}
                            className="group flex items-center justify-between gap-3 rounded-xl border border-slate-200/80 bg-slate-50/60 px-3.5 py-2.5 text-left text-sm text-slate-700 transition hover:border-blue-300 hover:bg-blue-50/70 hover:text-blue-900"
                          >
                            <span className="leading-snug">{item.question}</span>
                            <ArrowUpRight className="h-4 w-4 shrink-0 text-slate-400 transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5 group-hover:text-blue-600" />
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              )}

              {messages.map((message) => (
                <div key={message.id} className={`flex ${message.role === 'user' ? 'justify-end' : 'justify-start'}`}>
                  {message.role === 'assistant' ? (
                    <AssistantResponse
                      content={message.content}
                      data={message.data}
                      source={message.source}
                      avatarSrc={sophiyaAvatar}
                      suggestions={message.source?.tool === 'greeting' || message.source?.tool === 'capabilities' ? suggestions.map((item) => item.question) : undefined}
                      onSuggestion={(question) => { void send(question); }}
                    />
                  ) : (
                    <div className={`max-w-[82%] rounded-2xl rounded-br-sm bg-gradient-to-br from-blue-600 to-blue-700 px-4 py-2.5 text-[13.5px] leading-6 text-white shadow-sm shadow-blue-900/15 ${message.failed ? 'opacity-60' : ''}`}>
                      <p className="whitespace-pre-wrap">{message.content}</p>
                    </div>
                  )}
                </div>
              ))}

              {isLoading && (
                <div className="flex items-start gap-2.5">
                  <img
                    src={sophiyaAvatar}
                    alt="Sophiya"
                    className="mt-0.5 h-8 w-8 shrink-0 rounded-full object-cover object-top ring-1 ring-blue-200"
                  />
                  <div className="inline-flex items-center gap-2.5 rounded-2xl rounded-tl-sm border border-slate-200/90 bg-white px-4 py-3 shadow-sm">
                    <span className="flex gap-1" aria-label="Sophiya is thinking">
                      <i className="h-2 w-2 animate-bounce rounded-full bg-blue-500" />
                      <i className="h-2 w-2 animate-bounce rounded-full bg-blue-400 [animation-delay:120ms]" />
                      <i className="h-2 w-2 animate-bounce rounded-full bg-blue-300 [animation-delay:240ms]" />
                    </span>
                    <span className="text-xs font-medium text-slate-500">Sophiya is thinking…</span>
                  </div>
                </div>
              )}

              {error && (
                <div className="rounded-2xl border border-red-200 bg-red-50/90 p-4 text-sm text-red-700 shadow-sm">
                  <p className="font-medium">{error}</p>
                  {suggestions.length > 0 && (
                    <div className="mt-3 grid gap-2">
                      {suggestions.map((item) => (
                        <button
                          key={item.question}
                          type="button"
                          onClick={() => void send(item.question)}
                          disabled={isLoading}
                          className="rounded-xl border border-red-200/80 bg-white px-3 py-2 text-left text-xs leading-5 text-slate-700 transition hover:border-blue-300 hover:bg-blue-50 disabled:opacity-50"
                        >
                          {item.question}
                        </button>
                      ))}
                    </div>
                  )}
                  <button
                    type="button"
                    onClick={retry}
                    disabled={isLoading}
                    className="mt-3 inline-flex items-center gap-1.5 rounded-lg bg-red-100 px-3 py-1.5 text-xs font-semibold text-red-800 transition hover:bg-red-200"
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                    Retry
                  </button>
                </div>
              )}
            </>
          )}
          </div>
        </div>

        {!isHistoryOpen && (
          <footer className="border-t border-slate-200/80 bg-white px-4 py-3.5 pb-[max(0.875rem,env(safe-area-inset-bottom))] sm:px-5">
            <div className={isFullscreen ? 'mx-auto w-full max-w-4xl' : ''}>
            <div className="flex items-end gap-2 rounded-2xl border border-slate-200 bg-slate-50/60 p-2 shadow-inner transition focus-within:border-blue-500 focus-within:bg-white focus-within:ring-4 focus-within:ring-blue-500/10">
              <textarea
                ref={inputRef}
                value={draft}
                onChange={(event) => setDraft(event.target.value)}
                onKeyDown={(event) => { if (event.key === 'Enter' && !event.shiftKey) { event.preventDefault(); submit(); } }}
                rows={1}
                maxLength={2000}
                placeholder="Ask Sophiya about sales, stock, HR…"
                className="max-h-28 min-h-10 flex-1 resize-none border-0 bg-transparent px-2.5 py-2 text-sm text-slate-900 outline-none placeholder:text-slate-400"
              />
              <button
                type="button"
                onClick={submit}
                disabled={!draft.trim() || isLoading}
                className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-gradient-to-br from-blue-600 to-blue-700 text-white shadow-sm shadow-blue-600/20 transition hover:from-blue-700 hover:to-blue-800 disabled:cursor-not-allowed disabled:from-slate-300 disabled:to-slate-300 disabled:shadow-none"
                aria-label="Send question"
              >
                <Send className="h-4 w-4" />
              </button>
            </div>
            <div className="mt-2 flex items-center justify-between px-1 text-[10.5px] text-slate-400">
              <span>Sophiya may make mistakes. Verify important ERP figures.</span>
              <span className="hidden sm:inline">Enter to send · Shift+Enter for newline</span>
            </div>
            </div>
          </footer>
        )}
      </aside>
    </>
  );
}
