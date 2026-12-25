import { useState, type FormEvent } from 'react';
import { X } from 'lucide-react';
import type { RecurrenceType } from '../lib/choreTypes';
import { validateNewChoreInput } from '../lib/choreEngine';

interface AddChoreModalProps {
  open: boolean;
  defaultRecurrence?: RecurrenceType;
  onClose: () => void;
  onCreate: (params: {
    title: string;
    category: string;
    description: string;
    recurrenceType: RecurrenceType;
    subTaskTitles?: string[];
    batchLabel?: string;
  }) => void;
}

const RECURRENCE_OPTIONS: { value: RecurrenceType; label: string; hint: string }[] = [
  { value: 'DAILY', label: 'Daily', hint: 'Resets 12:00 AM' },
  { value: 'ALTERNATE_DAY', label: 'Alternate Day', hint: '48-hour cycle' },
  { value: 'WEEKEND', label: 'Weekend', hint: 'Sat–Sun checklist' },
  { value: 'PIPELINE', label: 'Laundry Batch', hint: '5-stage workflow' },
];

export function AddChoreModal({
  open,
  defaultRecurrence = 'DAILY',
  onClose,
  onCreate,
}: AddChoreModalProps) {
  const [title, setTitle] = useState('');
  const [category, setCategory] = useState('Home');
  const [description, setDescription] = useState('');
  const [recurrenceType, setRecurrenceType] = useState<RecurrenceType>(defaultRecurrence);
  const [subTasksRaw, setSubTasksRaw] = useState('');
  const [error, setError] = useState<string | null>(null);

  if (!open) return null;

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    const check = validateNewChoreInput(title);
    if (!check.valid) {
      setError(check.error || 'Enter a chore name.');
      return;
    }

    const subTaskTitles =
      recurrenceType === 'PIPELINE'
        ? undefined
        : subTasksRaw
            .split('\n')
            .map((line) => line.trim())
            .filter(Boolean);

    onCreate({
      title: recurrenceType === 'PIPELINE' ? 'Clothes Management' : check.cleanTitle,
      category: recurrenceType === 'PIPELINE' ? 'Laundry' : category.trim() || 'Home',
      description:
        description.trim() ||
        (recurrenceType === 'PIPELINE' ? 'Progressive 5-stage laundry workflow.' : ''),
      recurrenceType,
      subTaskTitles,
      batchLabel: recurrenceType === 'PIPELINE' ? check.cleanTitle : undefined,
    });

    setTitle('');
    setCategory('Home');
    setDescription('');
    setSubTasksRaw('');
    setError(null);
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/45 p-0 backdrop-blur-xs sm:items-center sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="add-chore-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="animate-settle w-full max-w-lg rounded-t-3xl border border-[#E5E8E4] bg-white p-6 shadow-2xl sm:rounded-3xl dark:border-[#2A332F] dark:bg-[#171C1A]">
        <div className="mx-auto mb-3 h-1.5 w-10 rounded-full bg-[#DCE2DE] sm:hidden dark:bg-[#2F3934]" />
        <div className="flex items-center justify-between gap-4">
          <h2
            id="add-chore-title"
            className="text-lg font-bold text-[#141A18] dark:text-[#ECF0EE]"
          >
            {recurrenceType === 'PIPELINE' ? 'Start Laundry Batch' : 'Add Household Chore'}
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="flex h-10 w-10 items-center justify-center rounded-xl text-[#5A6560] hover:bg-[#EDF1EE] dark:text-[#98A49E] dark:hover:bg-[#242D29] transition-colors"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="mt-5 space-y-4">
          <fieldset>
            <legend className="text-xs font-semibold text-[#525E58] dark:text-[#9AA6A1]">
              Schedule type
            </legend>
            <div className="mt-2 grid grid-cols-2 gap-2">
              {RECURRENCE_OPTIONS.map((opt) => {
                const active = recurrenceType === opt.value;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    onClick={() => {
                      setRecurrenceType(opt.value);
                      setError(null);
                    }}
                    className={`rounded-xl border px-3 py-2.5 text-left transition-colors ${
                      active
                        ? 'border-[#1F6F5B] bg-[#EEF6F3] text-[#175949] dark:border-[#4DB69A] dark:bg-[#1A2F29] dark:text-[#7CD8BE]'
                        : 'border-[#E5E8E4] bg-white text-[#35403C] hover:bg-[#F7F8F6] dark:border-[#2A332F] dark:bg-[#141917] dark:text-[#C7D1CC] dark:hover:bg-[#1E2522]'
                    }`}
                  >
                    <div className="text-sm font-semibold">{opt.label}</div>
                    <div className="text-[11px] opacity-80">{opt.hint}</div>
                  </button>
                );
              })}
            </div>
          </fieldset>

          <div>
            <label
              htmlFor="chore-name-input"
              className="block text-xs font-semibold text-[#525E58] dark:text-[#9AA6A1]"
            >
              {recurrenceType === 'PIPELINE' ? 'Batch label' : 'Chore name'}
            </label>
            <input
              id="chore-name-input"
              type="text"
              value={title}
              onChange={(e) => {
                setTitle(e.target.value);
                if (error) setError(null);
              }}
              placeholder={
                recurrenceType === 'PIPELINE'
                  ? 'e.g. Bedsheets & Towels'
                  : 'e.g. Water balcony plants'
              }
              className="mt-1.5 h-11 w-full rounded-xl border border-[#DCE2DE] bg-[#FAFBF9] px-3.5 text-sm text-[#141A18] placeholder:text-[#7A8781] focus:border-[#1F6F5B] focus:bg-white focus:outline-none dark:border-[#2E3834] dark:bg-[#121614] dark:text-[#ECF0EE] dark:placeholder:text-[#66736E] dark:focus:border-[#4DB69A]"
              autoFocus
            />
            {error && (
              <p role="alert" className="mt-1.5 text-xs font-medium text-red-700 dark:text-red-400">
                {error}
              </p>
            )}
          </div>

          {recurrenceType !== 'PIPELINE' && (
            <>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label
                    htmlFor="chore-category-input"
                    className="block text-xs font-semibold text-[#525E58] dark:text-[#9AA6A1]"
                  >
                    Room / Category
                  </label>
                  <input
                    id="chore-category-input"
                    type="text"
                    value={category}
                    onChange={(e) => setCategory(e.target.value)}
                    placeholder="Kitchen, Balcony..."
                    className="mt-1.5 h-11 w-full rounded-xl border border-[#DCE2DE] bg-[#FAFBF9] px-3.5 text-sm text-[#141A18] focus:border-[#1F6F5B] focus:bg-white focus:outline-none dark:border-[#2E3834] dark:bg-[#121614] dark:text-[#ECF0EE] dark:focus:border-[#4DB69A]"
                  />
                </div>
                <div>
                  <label
                    htmlFor="chore-desc-input"
                    className="block text-xs font-semibold text-[#525E58] dark:text-[#9AA6A1]"
                  >
                    Notes (optional)
                  </label>
                  <input
                    id="chore-desc-input"
                    type="text"
                    value={description}
                    onChange={(e) => setDescription(e.target.value)}
                    placeholder="Short reminder"
                    className="mt-1.5 h-11 w-full rounded-xl border border-[#DCE2DE] bg-[#FAFBF9] px-3.5 text-sm text-[#141A18] focus:border-[#1F6F5B] focus:bg-white focus:outline-none dark:border-[#2E3834] dark:bg-[#121614] dark:text-[#ECF0EE] dark:focus:border-[#4DB69A]"
                  />
                </div>
              </div>

              <div>
                <label
                  htmlFor="chore-subtasks-input"
                  className="block text-xs font-semibold text-[#525E58] dark:text-[#9AA6A1]"
                >
                  Sub-tasks (optional, one per line)
                </label>
                <textarea
                  id="chore-subtasks-input"
                  rows={2}
                  value={subTasksRaw}
                  onChange={(e) => setSubTasksRaw(e.target.value)}
                  placeholder={'Check soil moisture\nMist indoor ferns'}
                  className="mt-1.5 w-full rounded-xl border border-[#DCE2DE] bg-[#FAFBF9] px-3.5 py-2.5 text-sm text-[#141A18] placeholder:text-[#7A8781] focus:border-[#1F6F5B] focus:bg-white focus:outline-none dark:border-[#2E3834] dark:bg-[#121614] dark:text-[#ECF0EE] dark:placeholder:text-[#66736E] dark:focus:border-[#4DB69A]"
                />
              </div>
            </>
          )}

          <div className="flex items-center justify-end gap-2.5 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="h-11 rounded-xl px-4 text-sm font-medium text-[#525E58] hover:bg-[#EDF1EE] dark:text-[#9AA6A1] dark:hover:bg-[#232B27] transition-colors"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="h-11 rounded-xl bg-[#1F6F5B] px-5 text-sm font-semibold text-white hover:bg-[#175949] dark:bg-[#4DB69A] dark:text-[#0F1211] dark:hover:bg-[#64C4AA] transition-colors"
            >
              {recurrenceType === 'PIPELINE' ? 'Create Batch' : 'Add Chore'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
