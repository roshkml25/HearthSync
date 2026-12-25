import { Check, CloudOff, Plus, Trash2 } from 'lucide-react';
import type { ChoreEntity, UserId } from '../lib/choreTypes';
import { formatTimeFromUtc } from '../lib/choreEngine';

interface LaundryPipelineCardProps {
  batches: ChoreEntity[];
  activeUserId: UserId;
  onToggleStage: (choreId: string, subTaskId: string) => void;
  onAddBatch: () => void;
  onDeleteBatch: (choreId: string) => void;
}

export function LaundryPipelineCard({
  batches,
  activeUserId,
  onToggleStage,
  onAddBatch,
  onDeleteBatch,
}: LaundryPipelineCardProps) {
  const actorLabel = (id: UserId | null) => {
    if (!id) return '';
    if (id === activeUserId) return 'You';
    return id === 'user_a' ? 'Phone A' : 'Partner';
  };

  return (
    <section
      aria-labelledby="laundry-heading"
      className="rounded-3xl border border-[#E5E8E4] bg-white p-5 dark:border-[#262E2A] dark:bg-[#171C1A]"
    >
      <div className="flex items-start justify-between gap-3">
        <div>
          <h2
            id="laundry-heading"
            className="text-base font-bold tracking-tight text-[#141A18] dark:text-[#ECF0EE]"
          >
            Laundry Pipeline
          </h2>
          <p className="mt-0.5 text-xs text-[#5A6560] dark:text-[#98A49E]">
            5-stage workflow · {batches.length} active batch{batches.length === 1 ? '' : 'es'}
          </p>
        </div>
        <button
          type="button"
          onClick={onAddBatch}
          className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-[#EEF3F0] px-3 text-xs font-semibold text-[#175949] hover:bg-[#DFEBE5] dark:bg-[#202C28] dark:text-[#6AD0B4] dark:hover:bg-[#273631] transition-colors whitespace-nowrap shrink-0"
        >
          <Plus className="h-3.5 w-3.5" aria-hidden="true" />
          New Batch
        </button>
      </div>

      {batches.length === 0 ? (
        <div className="mt-5 rounded-2xl bg-[#F7F8F6] p-5 text-center dark:bg-[#121614]">
          <p className="text-sm font-medium text-[#35403C] dark:text-[#C7D1CC]">
            No active laundry batches
          </p>
          <p className="mt-1 text-xs text-[#5A6560] dark:text-[#98A49E]">
            Start a batch when you load the washing machine.
          </p>
        </div>
      ) : (
        <div className="mt-4 divide-y divide-[#ECF0ED] dark:divide-[#242C28]">
          {batches.map((batch) => {
            const doneCount = batch.subTasks.filter((s) => s.isCompleted).length;
            const totalCount = Math.max(batch.subTasks.length, 1);
            const pct = Math.round((doneCount / totalCount) * 100);
            const nextStage = batch.subTasks.find((s) => !s.isCompleted);

            return (
              <div key={batch.id} className="py-4 first:pt-1 last:pb-0">
                <div className="flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <h3 className="text-sm font-semibold text-[#141A18] dark:text-[#ECF0EE] truncate">
                      {batch.batchLabel || batch.title}
                    </h3>
                    <div className="mt-0.5 flex flex-wrap items-center gap-x-2 text-xs text-[#5A6560] dark:text-[#98A49E]">
                      <span className="tabular-nums">
                        {doneCount}/{totalCount} stages
                      </span>
                      <span aria-hidden="true">·</span>
                      <span>
                        {batch.isCompleted
                          ? 'In wardrobe'
                          : nextStage
                            ? `Next: ${nextStage.title}`
                            : 'Complete'}
                      </span>
                      {batch.syncStatus === 'PENDING_UPLOAD' && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="inline-flex items-center gap-1 font-medium text-[#B45309] dark:text-[#F59E0B]">
                            <CloudOff className="h-3 w-3" aria-hidden="true" />
                            Pending
                          </span>
                        </>
                      )}
                    </div>
                  </div>
                  {batches.length > 1 && (
                    <button
                      type="button"
                      onClick={() => onDeleteBatch(batch.id)}
                      aria-label={`Remove ${batch.batchLabel || batch.title}`}
                      className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-[#5A6560] hover:bg-red-50 hover:text-red-700 dark:text-[#98A49E] dark:hover:bg-red-950/40 dark:hover:text-red-400 transition-colors"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>

                {/* Progress bar */}
                <div
                  className="mt-3 h-2 w-full overflow-hidden rounded-full bg-[#EDF1EE] dark:bg-[#242C28]"
                  aria-hidden="true"
                >
                  <div
                    className="h-full rounded-full bg-[#1F6F5B] transition-all duration-300 ease-out dark:bg-[#4DB69A]"
                    style={{ width: `${pct}%` }}
                  />
                </div>

                {/* Progressive 5-stage stepper */}
                <ol className="mt-3 space-y-1">
                  {batch.subTasks.map((stage, idx) => (
                    <li key={stage.id}>
                      <button
                        type="button"
                        onClick={() => onToggleStage(batch.id, stage.id)}
                        aria-pressed={stage.isCompleted}
                        className="flex min-h-[40px] w-full items-center justify-between gap-2 rounded-xl px-2 py-1.5 text-left hover:bg-[#F4F7F5] dark:hover:bg-[#1E2522] transition-colors"
                      >
                        <span className="flex items-center gap-2.5 min-w-0">
                          <span
                            className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[11px] font-semibold transition-colors tabular-nums ${
                              stage.isCompleted
                                ? 'bg-[#1F6F5B] text-white dark:bg-[#4DB69A] dark:text-[#0F1211]'
                                : 'bg-[#EDF1EE] text-[#525E58] dark:bg-[#262E2A] dark:text-[#98A49E]'
                            }`}
                          >
                            {stage.isCompleted ? <Check className="h-3 w-3 stroke-[3]" /> : idx + 1}
                          </span>
                          <span
                            className={`text-[13px] font-medium truncate ${
                              stage.isCompleted
                                ? 'text-[#141A18] dark:text-[#ECF0EE]'
                                : 'text-[#5A6560] dark:text-[#98A49E]'
                            }`}
                          >
                            {stage.title}
                          </span>
                        </span>
                        {stage.isCompleted && stage.completedAtTimestamp && (
                          <span className="shrink-0 text-[11px] text-[#5A6560] dark:text-[#8E9B95] tabular-nums">
                            {actorLabel(stage.completedByUserId)} ·{' '}
                            {formatTimeFromUtc(stage.completedAtTimestamp)}
                          </span>
                        )}
                      </button>
                    </li>
                  ))}
                </ol>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}
