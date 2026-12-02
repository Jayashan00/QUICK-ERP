import {
  ArrowRightLeft,
  Check,
  Copy,
  Download,
  Eye,
  Mail,
  MoreHorizontal,
  Pause,
  Pencil,
  Play,
  Printer,
  Trash2,
  X,
} from 'lucide-react';
import { Dropdown, type DropdownItem } from '@/shared/components/common/Dropdown';
import { IconButton } from '@/shared/components/common/IconButton';

interface RowActionsProps {
  actions: DropdownItem[];
}

function resolveActionIcon(item: DropdownItem) {
  if (item.icon) return item.icon;
  const key = `${item.key} ${item.label}`.toLowerCase();
  if (key.includes('view') || key.includes('detail') || key.includes('preview')) return <Eye size={14} />;
  if (key.includes('edit') || key.includes('configure')) return <Pencil size={14} />;
  if (key.includes('delete') || key.includes('remove') || item.danger) return <Trash2 size={14} />;
  if (key.includes('suspend') || key.includes('pause') || key.includes('deactivate')) return <Pause size={14} />;
  if (key.includes('reactivate') || key.includes('activate') || key.includes('resume')) return <Play size={14} />;
  if (key.includes('mail') || key.includes('send') || key.includes('email')) return <Mail size={14} />;
  if (key.includes('convert')) return <ArrowRightLeft size={14} />;
  if (key.includes('download') || key.includes('export')) return <Download size={14} />;
  if (key.includes('print')) return <Printer size={14} />;
  if (key.includes('copy') || key.includes('duplicate')) return <Copy size={14} />;
  if (key.includes('approve') || key.includes('confirm')) return <Check size={14} />;
  if (key.includes('cancel') || key.includes('reject')) return <X size={14} />;
  return null;
}

export function RowActions({ actions }: RowActionsProps) {
  if (actions.length === 0) return null;

  const canRenderInline = actions.length <= 4 && actions.every((item) => resolveActionIcon(item) !== null);

  if (canRenderInline) {
    return (
      <div className="flex items-center justify-end gap-1.5">
        {actions.map((item) => {
          const icon = resolveActionIcon(item);
          return (
            <button
              key={item.key}
              type="button"
              title={item.label}
              aria-label={item.label}
              disabled={item.disabled}
              onClick={item.onClick}
              className={
                item.danger
                  ? 'flex size-8 items-center justify-center rounded-lg border border-slate-200/80 bg-white/80 text-rose-600 transition-colors hover:border-rose-300 hover:bg-rose-50 disabled:pointer-events-none disabled:opacity-40'
                  : 'flex size-8 items-center justify-center rounded-lg border border-slate-200/80 bg-white/80 text-slate-600 transition-colors hover:border-purple-300 hover:text-[#6d28d9] disabled:pointer-events-none disabled:opacity-40'
              }
            >
              {icon}
            </button>
          );
        })}
      </div>
    );
  }

  return (
    <Dropdown
      align="right"
      trigger={
        <IconButton
          type="button"
          label="Row actions"
          icon={<MoreHorizontal size={16} />}
        />
      }
      items={actions}
    />
  );
}
