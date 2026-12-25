import { useState } from 'react';
import { Check, ChevronDown, ChevronUp, CloudOff, Trash2 } from 'lucide-react';
import type { ChoreEntity, UserId } from '../lib/choreTypes';
import { formatTimeFromUtc } from '../lib/choreEngine';

interface ChoreCardProps {
  chore: ChoreEntity;
  activeUserId: UserId;
  scheduleHint: string;
  onToggleChore: (choreId: string) => void;
  onToggleSubTask: (choreId: string, subTaskId: string) => void;
  onDeleteChore?: (choreId: string) => void;
}

function getActorLabel(actorId: UserId | null, activeUserId: UserId): string {
  if (!actorId) return '';
  if (actorId === activeUserId) return 'You';
  return actorId === 'user_a' ? 'Phone A' : 'Partner';
}

export function ChoreCard({
  chore,
  activeUserId,
  scheduleHint,
  onToggleChore,
  onToggleSubTask,
  onDeleteChore,
}: ChoreCardProps) {
  const [expanded, setExpanded] = useState(chore.id === 'dusting' || chore.id === 'eod_sink_check');
  const hasSubTasks = chore.subTasks.length > 0;
  const subDoneCount = chore.subTasks.filter((s) => s.isCompleted).length;
  const isDoneByPartner =
    chore.completedByUserId !== null && chore.completedByUserId !== activeUserId;

  return (
    <article
      className={`group rounded-2xl border transition-colors duration-200 ${
        chore.isCompleted
          ? 'bg-[#F2F6F4]/80 border-[#DAE4DF] dark:bg-[#141A18] dark:border-[#242D29]'
          : 'bg-white border-[#E5E8E4] dark:bg-[#171C1A] dark:border-[#262E2A]'
      }`}
    >
      <div className="flex items-start gap-3.5 p-4">
        <button
          type="button"
          onClick={() => onToggleChore(chore.id)}
          aria-pressed={chore.isCompleted}
          aria-label={`${chore.isCompleted ? 'Mark incomplete' : 'Mark complete'}: ${chore.title}`}
          className={`mt-0.5 flex h-11 w-11 -m-2 shrink-0 items-center justify-center rounded-xl focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1F6F5B]`}
        >
          <span
            className={`flex h-6 w-6 items-center justify-center rounded-lg border-2 transition-all duration-150 ${
              chore.isCompleted
                ? 'animate-check-pop border-[#1F6F5B] bg-[#1F6F5B] text-white dark:border-[#4DB69A] dark:bg-[#4DB69A] dark:text-[#0F1211]'
                : 'border-[#B8C2BD] bg-white hover:border-[#1F6F5B] dark:border-[#43504A] dark:bg-[#171C1A] dark:hover:border-[#4DB69A]'
            }`}
          >
            {chore.isCompleted && <Check className="h-4 w-4 stroke-[3]" />}
          </span>
        </button>

        <div className="min-w-0 flex-1">
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <h3
                className={`text-[15px] font-semibold leading-snug transition-colors ${
                  chore.isCompleted
                    ? 'text-[#5A6560] line-through decoration-[#1F6F5B]/60 dark:text-[#8E9B95] dark:decoration-[#4DB69A]/70'
                    : 'text-[#141A18] dark:text-[#ECF0EE]'
                }`}
              >
                {chore.title}
              </h3>

              {/* Unboxed quiet metadata line with typographic separators */}
              <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-[#5A6560] dark:text-[#98A49E]">
                <span>{chore.category}</span>
                <span aria-hidden="true">·</span>
                <span>{scheduleHint}</span>
                {hasSubTasks && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="tabular-nums">
                      {subDoneCount}/{chore.subTasks.length} checks
                    </span>
                  </>
                )}
                {chore.syncStatus === 'PENDING_UPLOAD' && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="inline-flex items-center gap-1 font-medium text-[#B45309] dark:text-[#F59E0B]">
                      <CloudOff className="h-3 w-3" aria-hidden="true" />
                      Pending upload
                    </span>
                  </>
                )}
              </div>
            </div>

            <div className="flex items-center gap-1 shrink-0">
              {hasSubTasks && (
                <button
                  type="button"
                  onClick={() => setExpanded((prev) => !prev)}
                  aria-expanded={expanded}
                  aria-label={`${expanded ? 'Collapse' : 'Expand'} checklist for ${chore.title}`}
                  className="flex h-9 w-9 items-center justify-center rounded-lg text-[#5A6560] hover:bg-[#EDF1EE] hover:text-[#141A18] dark:text-[#98A49E] dark:hover:bg-[#232B27] dark:hover:text-[#ECF0EE] transition-colors"
                >
                  {expanded ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
                </button>
              )}
              {chore.isCustom && onDeleteChore && (
                <button
                  type="button"
                  onClick={() => onDeleteChore(chore.id)}
                  aria-label={`Delete custom chore ${chore.title}`}
                  className="flex h-9 w-9 items-center justify-center rounded-lg text-[#5A6560] hover:bg-red-50 hover:text-red-700 dark:text-[#98A49E] dark:hover:bg-red-950/40 dark:hover:text-red-400 transition-colors"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              )}
            </div>
          </div>

          {chore.description && !chore.isCompleted && (
            <p className="mt-1.5 text-[13px] leading-relaxed text-[#525E58] dark:text-[#A4B0AA]">
              {chore.description}
            </p>
          )}

          {/* Attribution line when completed */}
          {chore.isCompleted && chore.completedByUserId && chore.completedAtTimestamp && (
            <div className="mt-2.5 flex items-center gap-2 text-xs">
              <span
                className={`flex h-5 w-5 items-center justify-center rounded-full text-[10px] font-bold text-white ${
                  isDoneByPartner
                    ? 'bg-[#4F46E5] dark:bg-[#6366F1]'
                    : 'bg-[#1F6F5B] dark:bg-[#4DB69A] dark:text-[#0F1211]'
                }`}
                aria-hidden="true"
              >
                {getActorLabel(chore.completedByUserId, activeUserId).slice(0, 1)}
              </span>
              <span className="font-medium text-[#35403C] dark:text-[#C7D1CC] tabular-nums">
                Done by {getActorLabel(chore.completedByUserId, activeUserId)} ·{' '}
                {formatTimeFromUtc(chore.completedAtTimestamp)}
              </span>
            </div>
          )}
        </div>
      </div>

      {/* Expandable subtasks checklist separated by a subtle hairline */}
      {hasSubTasks && expanded && (
        <div className="border-t border-[#EBF0EC] px-4 py-3 dark:border-[#222A26]">
          <ul className="space-y-1">
            {chore.subTasks.map((sub) => (
              <li key={sub.id}>
                <button
                  type="button"
                  onClick={() => onToggleSubTask(chore.id, sub.id)}
                  aria-pressed={sub.isCompleted}
                  className="flex min-h-[40px] w-full items-center justify-between gap-3 rounded-xl px-2 py-1.5 text-left hover:bg-[#F3F6F4] dark:hover:bg-[#1E2522] transition-colors"
                >
                  <span className="flex items-center gap-2.5 min-w-0">
                    <span
                      className={`flex h-4.5 w-4.5 shrink-0 items-center justify-center rounded-md border transition-colors ${
                        sub.isCompleted
                          ? 'border-[#1F6F5B] bg-[#1F6F5B] text-white dark:border-[#4DB69A] dark:bg-[#4DB69A] dark:text-[#0F1211]'
                          : 'border-[#B8C2BD] dark:border-[#43504A]'
                      }`}
                    >
                      {sub.isCompleted && <Check className="h-3 w-3 stroke-[3]" />}
                    </span>
                    <span
                      className={`text-[13px] truncate ${
                        sub.isCompleted
                          ? 'text-[#5A6560] line-through dark:text-[#8E9B95]'
                          : 'text-[#1F2724] dark:text-[#E1E7E4]'
                      }`}
                    >
                      {sub.title}
                    </span>
                  </span>
                  {sub.isCompleted && sub.completedAtTimestamp && (
                    <span className="shrink-0 text-[11px] text-[#66726D] dark:text-[#8E9B95] tabular-nums">
                      {getActorLabel(sub.completedByUserId, activeUserId)} ·{' '}
                      {formatTimeFromUtc(sub.completedAtTimestamp)}
                    </span>
                  )}
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
    </article>
  );
}
