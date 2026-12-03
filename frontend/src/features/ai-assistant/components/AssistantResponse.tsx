import { useEffect, useRef, useState } from 'react';
import { ArrowUpRight, Check, CheckCircle2, ChevronDown, ChevronUp, Copy, Database, Info, Sparkles } from 'lucide-react';
import type { AiSource } from '../types';
import { AiStructuredResult } from './AiStructuredResult';
import { AiActionPreview } from './AiActionPreview';

type JsonRecord = Record<string, unknown>;
type AnswerBlock =
  | { type: 'heading'; content: string }
  | { type: 'text'; content: string }
  | { type: 'list'; items: string[] };

const INTERNAL_FIELDS = new Set(['module', 'tool', 'tenantId', 'productId', 'items', 'count', 'returned', 'resource', 'label', 'greeting', 'help', 'sensitiveFieldsIncluded']);
const TITLE_FIELDS = new Set(['name', 'legalName', 'title', 'subject', 'firstName', 'lastName', 'customer', 'reference', 'referenceNumber', 'ticketNumber', 'code']);
const SUBTITLE_FIELDS = new Set(['reference', 'referenceNumber', 'ticketNumber', 'code', 'sku', 'employeeCode', 'designationName']);

function isRecord(value: unknown): value is JsonRecord {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function humanize(value: string) {
  return value
    .replace(/^get/, '')
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/[_-]+/g, ' ')
    .replace(/\b\w/g, (letter) => letter.toUpperCase())
    .trim();
}

/** Safely renders **bold** and `code` inline tokens without HTML injection. */
function renderInlineTokens(text: string) {
  const parts = text.split(/(\*\*[^*]+\*\*|`[^`]+`)/g);
  return parts.map((part, idx) => {
    if (part.startsWith('**') && part.endsWith('**') && part.length > 4) {
      return <strong key={idx} className="font-semibold text-slate-950">{part.slice(2, -2)}</strong>;
    }
    if (part.startsWith('`') && part.endsWith('`') && part.length > 2) {
      return <code key={idx} className="rounded bg-blue-50/90 px-1.5 py-0.5 font-mono text-[12px] font-medium text-blue-800">{part.slice(1, -1)}</code>;
    }
    return part;
  });
}

function answerBlocks(content: string): AnswerBlock[] {
  const blocks: AnswerBlock[] = [];
  let textLines: string[] = [];
  let listItems: string[] = [];
  const flushText = () => { if (textLines.length) blocks.push({ type: 'text', content: textLines.join(' ') }); textLines = []; };
  const flushList = () => { if (listItems.length) blocks.push({ type: 'list', items: listItems }); listItems = []; };

  content.split(/\r?\n/).forEach((rawLine) => {
    const line = rawLine.trim();
    if (!line) { flushText(); flushList(); return; }
    const heading = line.match(/^#{1,6}\s+(.+)$/);
    if (heading) { flushText(); flushList(); blocks.push({ type: 'heading', content: heading[1].trim() }); return; }
    const listed = line.match(/^(?:\d+[.)]|[-*])\s+(.+)$/);
    if (listed) { flushText(); listItems.push(listed[1].trim()); return; }
    flushList(); textLines.push(line);
  });
  flushText(); flushList();
  return blocks;
}

function PlainAnswer({ content }: { content: string }) {
  return (
    <div className="space-y-2.5">
      {answerBlocks(content).map((block, blockIndex) => {
        if (block.type === 'heading') {
          return (
            <h4 key={`heading-${blockIndex}`} className="pt-1 text-[13px] font-semibold tracking-tight text-slate-900">
              {renderInlineTokens(block.content)}
            </h4>
          );
        }
        if (block.type === 'text') {
          return (
            <p key={`text-${blockIndex}`} className="whitespace-pre-wrap text-[14px] leading-6 text-slate-800">
              {renderInlineTokens(block.content)}
            </p>
          );
        }
        return (
          <ol key={`list-${blockIndex}`} className="space-y-2 pt-0.5">
            {block.items.map((item, itemIndex) => (
              <li key={`${itemIndex}-${item}`} className="flex items-start gap-2.5 rounded-xl border border-slate-200/70 bg-slate-50/60 px-3.5 py-2.5">
                <span className="mt-0.5 grid h-5 w-5 shrink-0 place-items-center rounded-full bg-blue-100 text-[11px] font-semibold text-blue-700">{itemIndex + 1}</span>
                <span className="min-w-0 text-[13.5px] leading-5 text-slate-800">{renderInlineTokens(item)}</span>
              </li>
            ))}
          </ol>
        );
      })}
    </div>
  );
}

function displayValue(value: unknown): string {
  if (value === null || value === undefined || value === '') return '—';
  if (typeof value === 'boolean') return value ? 'Yes' : 'No';
  if (typeof value === 'number') return new Intl.NumberFormat().format(value);
  if (Array.isArray(value)) return value.map(displayValue).join(', ') || '—';
  if (isRecord(value)) return Object.entries(value).map(([key, nested]) => `${humanize(key)}: ${displayValue(nested)}`).join(' · ');
  return String(value).replace(/_/g, ' ');
}

function detailEntries(record: JsonRecord) {
  return Object.entries(record).filter(([key, value]) =>
    !INTERNAL_FIELDS.has(key) && !TITLE_FIELDS.has(key) && !SUBTITLE_FIELDS.has(key)
    && key !== 'id' && key !== 'status' && value !== null && value !== undefined && value !== '',
  );
}

function recordTitle(record: JsonRecord, index: number) {
  const fullName = [record.firstName, record.lastName].filter(Boolean).join(' ');
  return String(record.name || record.legalName || record.title || record.subject || fullName || record.customer
    || record.reference || record.referenceNumber || record.ticketNumber || record.code || record.employeeCode || `Result ${index + 1}`);
}

function statusClasses(status: string) {
  const normalized = status.toLowerCase().replace(/_/g, ' ');
  if (/(inactive|suspended|terminated|overdue|failed|offline)/.test(normalized)) return 'bg-red-50 text-red-700 ring-1 ring-red-200/70';
  if (/(pending|leave|degraded|draft|partial)/.test(normalized)) return 'bg-amber-50 text-amber-700 ring-1 ring-amber-200/70';
  return 'bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200/70';
}

function RecordCard({ record, index }: { record: JsonRecord; index: number }) {
  const title = recordTitle(record, index);
  const subtitles = ['reference', 'referenceNumber', 'ticketNumber', 'code', 'employeeCode', 'designationName', 'sku']
    .map((key) => record[key])
    .filter((value) => value !== null && value !== undefined && value !== '' && String(value) !== title)
    .map(String);
  const status = typeof record.status === 'string' ? record.status : null;
  const details = detailEntries(record);

  return (
    <article className="rounded-xl border border-slate-200/90 bg-white p-3.5 shadow-sm shadow-slate-200/40 transition hover:border-blue-200">
      <div className="flex items-start gap-3">
        <span className="grid h-7 w-7 shrink-0 place-items-center rounded-lg bg-blue-50 text-xs font-semibold text-blue-700 ring-1 ring-blue-100">{index + 1}</span>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <h4 className="min-w-0 break-words text-sm font-semibold leading-5 text-slate-900">{title}</h4>
            {status && <span className={`rounded-full px-2.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide ${statusClasses(status)}`}>{displayValue(status)}</span>}
          </div>
          {subtitles.length > 0 && <p className="mt-0.5 break-words text-xs leading-4 text-slate-400">{subtitles.join(' · ')}</p>}
        </div>
      </div>

      {details.length > 0 && (
        <dl className="mt-3 divide-y divide-slate-100 border-t border-slate-100">
          {details.map(([key, value]) => (
            <div key={key} className="grid grid-cols-1 gap-0.5 py-2 text-xs leading-5 sm:grid-cols-[minmax(88px,0.42fr)_minmax(0,1fr)] sm:gap-3">
              <dt className="font-medium text-slate-400">{humanize(key)}</dt>
              <dd className="min-w-0 break-words font-medium tabular-nums text-slate-800">{displayValue(value)}</dd>
            </div>
          ))}
        </dl>
      )}
    </article>
  );
}

function SummaryGrid({ data }: { data: JsonRecord }) {
  const entries = Object.entries(data).filter(([key, value]) =>
    !INTERNAL_FIELDS.has(key) && key !== 'branchId' && value !== null && value !== undefined && value !== '',
  );
  if (!entries.length) return null;
  return (
    <dl className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
      {entries.map(([key, value]) => (
        <div key={key} className="rounded-xl border border-slate-200/80 bg-slate-50/70 p-3">
          <dt className="text-[10px] font-medium uppercase tracking-wider text-slate-400">{humanize(key)}</dt>
          <dd className="mt-1 break-words text-base font-bold leading-5 tabular-nums text-slate-900">{displayValue(value)}</dd>
        </div>
      ))}
    </dl>
  );
}

interface AssistantResponseProps {
  content: string;
  source?: AiSource;
  data?: unknown;
  suggestions?: string[];
  onSuggestion?: (question: string) => void;
  avatarSrc?: string;
}

export function AssistantResponse({ content, source, data, suggestions = [], onSuggestion, avatarSrc }: AssistantResponseProps) {
  const [copied, setCopied] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [isOverflowing, setIsOverflowing] = useState(false);
  const bodyRef = useRef<HTMLDivElement>(null);
  const structured = isRecord(data) ? data : null;
  const resultStatus = typeof structured?.status === 'string' ? structured.status : null;
  const isKnowledge = structured?.operation === 'search_erp_knowledge' || structured?.operation === 'search_platform_knowledge';
  const verifiedStructured = structured && typeof structured.operation === 'string';
  const items = structured && Array.isArray(structured.items) ? structured.items.filter(isRecord) : [];
  const isIntroduction = source?.tool === 'greeting' || source?.tool === 'capabilities';
  const fallbackUsed = content.includes('AI provider was temporarily unavailable');
  const hasRealModule = Boolean(source?.module && source.module !== 'assistant');

  useEffect(() => {
    const el = bodyRef.current;
    if (!el) return;
    const checkOverflow = () => {
      setIsOverflowing(el.scrollHeight > 340);
    };
    checkOverflow();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(checkOverflow);
    observer.observe(el);
    return () => observer.disconnect();
  }, [content, data]);

  const statusMeta = isIntroduction
    ? { label: 'Ready to help', tone: 'text-slate-400', showCheck: false }
    : resultStatus === 'ERROR'
      ? { label: 'Operation unavailable', tone: 'text-red-600', showCheck: false }
      : resultStatus === 'PARTIAL' || source?.tool === 'tool_limit'
        ? { label: 'Partially verified', tone: 'text-amber-600', showCheck: false }
        : resultStatus === 'EMPTY'
          ? { label: 'No matching records', tone: 'text-slate-400', showCheck: false }
          : resultStatus === 'SUCCESS' && isKnowledge
            ? { label: 'Product knowledge', tone: 'text-blue-600', showCheck: true }
            : resultStatus === 'SUCCESS'
              ? { label: 'Verified ERP data', tone: 'text-emerald-600', showCheck: true }
              : { label: '', tone: 'text-slate-400', showCheck: false };

  const copyContent = () => {
    if (!content || typeof navigator === 'undefined' || !navigator.clipboard) return;
    void navigator.clipboard.writeText(content).then(() => {
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    }).catch(() => {});
  };

  return (
    <div className="group/card w-full min-w-0 overflow-hidden rounded-2xl rounded-tl-sm border border-slate-200/80 bg-white shadow-sm shadow-slate-200/50 sm:w-[96%]">
      <div className="flex items-center justify-between gap-2 px-3.5 pt-3 pb-1 sm:px-4 sm:pt-3.5">
        <div className="flex min-w-0 items-center gap-2.5">
          {avatarSrc ? (
            <img
              src={avatarSrc}
              alt="Sophiya"
              className="h-7 w-7 shrink-0 rounded-full object-cover object-top ring-1 ring-blue-300/70"
            />
          ) : (
            <span className="grid h-7 w-7 shrink-0 place-items-center rounded-full bg-blue-600 text-[11px] font-bold text-white">S</span>
          )}
          <div className="flex min-w-0 flex-wrap items-center gap-x-1.5 gap-y-0.5">
            <h3 className="text-xs font-semibold text-slate-900">Sophiya</h3>
            {statusMeta.label && (
              <>
                <span className="text-slate-300" aria-hidden="true">·</span>
                <span className={`inline-flex items-center gap-1 text-[11px] font-medium ${statusMeta.tone}`}>
                  {statusMeta.showCheck && <CheckCircle2 className="h-3 w-3 shrink-0" aria-hidden="true" />}
                  {statusMeta.label}
                </span>
              </>
            )}
          </div>
        </div>

        <div className="flex items-center gap-1.5">
          {hasRealModule && !isIntroduction && (
            <span className="inline-flex items-center gap-1 rounded-full bg-slate-100/80 px-2 py-0.5 text-[10px] font-medium capitalize text-slate-500">
              <Database className="h-2.5 w-2.5 text-slate-400" />
              {source!.module}
            </span>
          )}
          {content && (
            <button
              type="button"
              onClick={copyContent}
              title="Copy response"
              aria-label="Copy response"
              className="rounded-lg p-1 text-slate-400 opacity-100 transition hover:bg-slate-100 hover:text-slate-600 focus:opacity-100 sm:text-slate-300 sm:opacity-0 sm:group-hover/card:opacity-100"
            >
              {copied ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <Copy className="h-3.5 w-3.5" />}
            </button>
          )}
        </div>
      </div>

      <div className="space-y-3 px-4 pb-4 pt-2">
        <div className="relative">
          <div
            ref={bodyRef}
            className={`space-y-3 ${!expanded && isOverflowing ? 'max-h-[300px] overflow-hidden' : ''}`}
          >
            {verifiedStructured ? (
              <>
                <PlainAnswer content={content} />
                {structured?.handoffOnly === true
                  ? <AiActionPreview value={structured} />
                  : isRecord(structured?.data)
                    ? <SummaryGrid data={structured.data} />
                    : <AiStructuredResult value={structured} />}
              </>
            ) : items.length > 0 ? (
              <>
                <p className="inline-flex items-center gap-1.5 rounded-full bg-slate-100/80 px-2.5 py-1 text-xs font-medium text-slate-600">
                  <Info className="h-3.5 w-3.5 text-blue-600" />
                  {items.length} record{items.length === 1 ? '' : 's'} found
                </p>
                <div className="space-y-2.5">
                  {items.map((item, index) => (
                    <RecordCard key={String(item.id ?? item.reference ?? index)} record={item} index={index} />
                  ))}
                </div>
              </>
            ) : (
              <>
                <PlainAnswer content={content} />
                {structured && !isIntroduction && <SummaryGrid data={structured} />}
              </>
            )}
          </div>

          {!expanded && isOverflowing && (
            <div
              className="pointer-events-none absolute inset-x-0 bottom-0 h-16 bg-gradient-to-t from-white via-white/90 to-transparent"
              aria-hidden="true"
            />
          )}
        </div>

        {isOverflowing && (
          <button
            type="button"
            onClick={() => setExpanded((prev) => !prev)}
            aria-expanded={expanded}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200/90 bg-slate-50/80 px-3 py-1.5 text-xs font-semibold text-blue-700 transition hover:border-blue-300 hover:bg-blue-50"
          >
            {expanded ? (
              <>
                <ChevronUp className="h-3.5 w-3.5" />
                Show less
              </>
            ) : (
              <>
                <ChevronDown className="h-3.5 w-3.5" />
                See more
              </>
            )}
          </button>
        )}

        {suggestions.length > 0 && onSuggestion && (
          <div className="border-t border-slate-100 pt-3">
            <p className="mb-2 flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
              <Sparkles className="h-3 w-3 text-blue-600" />
              Try asking Sophiya
            </p>
            <div className="grid gap-1.5">
              {suggestions.map((question) => (
                <button
                  key={question}
                  type="button"
                  onClick={() => onSuggestion(question)}
                  className="group flex items-center justify-between gap-2 rounded-xl border border-slate-200/80 bg-slate-50/70 px-3 py-2 text-left text-xs leading-5 text-slate-700 transition hover:border-blue-300 hover:bg-blue-50/70 hover:text-blue-800"
                >
                  <span>{question}</span>
                  <ArrowUpRight className="h-3.5 w-3.5 shrink-0 text-slate-400 transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5 group-hover:text-blue-600" />
                </button>
              ))}
            </div>
          </div>
        )}

        {fallbackUsed && (
          <p className="rounded-xl border border-amber-200/70 bg-amber-50/70 px-3 py-2 text-[11px] leading-4 text-amber-800">
            Shown directly from authorized ERP data while the AI provider reconnects.
          </p>
        )}
      </div>
    </div>
  );
}
