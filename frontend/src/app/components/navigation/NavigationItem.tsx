import { useEffect, useState } from 'react';
import { ChevronDown, ChevronRight } from 'lucide-react';
import { Link, useLocation } from 'react-router-dom';

import type { NavigationItemConfig } from '@/app/config/navigationConfig';
import { cn } from '@/shared/utils/cn';

interface NavigationItemProps {
  item: NavigationItemConfig;
  collapsed: boolean;
  onNavigate?: () => void;
  end?: boolean;
}

function matchesPath(pathname: string, path?: string, end = false) {
  if (!path) return false;
  if (end) return pathname === path;
  return pathname === path || pathname.startsWith(`${path}/`);
}

export function NavigationItem({
  item,
  collapsed,
  onNavigate,
  end = false,
}: NavigationItemProps) {
  const { pathname } = useLocation();
  const hasChildren = Boolean(item.children?.length);
  const childIsActive = item.children?.some((child) => matchesPath(pathname, child.path)) ?? false;
  const isActive = matchesPath(pathname, item.path, end) || childIsActive;
  const [open, setOpen] = useState(isActive);
  const expanded = open;
  const Icon = item.icon;

  useEffect(() => {
    if (isActive) setOpen(true);
  }, [isActive, pathname]);

  const itemClasses = cn(
    'group relative flex min-h-10 w-full items-center gap-3 rounded-xl px-3 py-2 text-left text-sm font-medium transition-all duration-150',
    'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-purple-300 focus-visible:ring-offset-1 focus-visible:ring-offset-[#230b55]',
    isActive
      ? 'bg-gradient-to-r from-[#8b5cf6] to-[#6d28d9] text-white shadow-lg shadow-purple-950/40'
      : 'text-purple-100/85 hover:bg-white/10 hover:text-white',
    collapsed && 'lg:justify-center lg:px-2',
  );

  if (hasChildren) {
    return (
      <div>
        {collapsed && item.path && (
          <Link
            to={item.path}
            className={cn(itemClasses, 'hidden lg:flex')}
            title={item.label}
            aria-current={isActive ? 'page' : undefined}
          >
            {Icon && (
              <Icon
                size={19}
                className={cn('shrink-0', isActive ? 'text-white' : 'text-purple-200/80 group-hover:text-white')}
              />
            )}
            <span className="sr-only">{item.label}</span>
          </Link>
        )}
        <button
          type="button"
          className={cn(itemClasses, collapsed && 'lg:hidden')}
          aria-expanded={expanded}
          title={collapsed ? item.label : undefined}
          onClick={() => setOpen((current) => !current)}
        >
          {Icon && (
            <Icon
              size={19}
              className={cn('shrink-0', isActive ? 'text-white' : 'text-purple-200/80 group-hover:text-white')}
            />
          )}
          <span className={cn('min-w-0 flex-1 truncate', collapsed && 'lg:hidden')}>{item.label}</span>
          <span className={cn('ml-auto', isActive ? 'text-white/90' : 'text-purple-200/60', collapsed && 'lg:hidden')} aria-hidden="true">
            {expanded ? <ChevronDown size={16} /> : <ChevronRight size={16} />}
          </span>
        </button>

        {expanded && (
          <div className={cn('mt-1 space-y-1 pl-5', collapsed && 'lg:hidden')}>
            {item.children!.map((child) => (
              <NavigationItem
                key={child.path || child.label}
                item={child}
                collapsed={false}
                end={child.path === item.path}
                onNavigate={onNavigate}
              />
            ))}
          </div>
        )}
      </div>
    );
  }

  if (!item.path) return null;

  return (
    <Link
      to={item.path}
      className={itemClasses}
      title={collapsed ? item.label : undefined}
      aria-current={isActive ? 'page' : undefined}
      onClick={onNavigate}
    >
      {Icon && (
        <Icon
          size={19}
          className={cn('shrink-0', isActive ? 'text-white' : 'text-purple-200/80 group-hover:text-white')}
        />
      )}
      <span className={cn('min-w-0 flex-1 truncate', collapsed && 'lg:hidden')}>{item.label}</span>
      {item.badge !== undefined && (
        <span className={cn('rounded-full bg-slate-100 px-2 py-0.5 text-[11px] text-slate-600', collapsed && 'lg:hidden')}>
          {item.badge}
        </span>
      )}
    </Link>
  );
}
