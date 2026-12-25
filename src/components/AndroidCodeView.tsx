import { useMemo, useState } from 'react';
import { Check, Copy, Download, FileCode2, FolderArchive, Search } from 'lucide-react';
import {
  ANDROID_CODEBASE,
  CODE_GROUPS,
  downloadAndroidProjectZip,
  type AndroidSourceFile,
} from '../data/androidCodebase';

export function AndroidCodeView() {
  const [selectedPath, setSelectedPath] = useState(ANDROID_CODEBASE[0].path);
  const [groupFilter, setGroupFilter] = useState<'ALL' | AndroidSourceFile['group']>('ALL');
  const [query, setQuery] = useState('');
  const [copied, setCopied] = useState(false);
  const [downloading, setDownloading] = useState(false);

  const filteredFiles = useMemo(() => {
    const q = query.trim().toLowerCase();
    return ANDROID_CODEBASE.filter((file) => {
      if (groupFilter !== 'ALL' && file.group !== groupFilter) return false;
      if (!q) return true;
      return (
        file.path.toLowerCase().includes(q) ||
        file.summary.toLowerCase().includes(q) ||
        file.content.toLowerCase().includes(q)
      );
    });
  }, [groupFilter, query]);

  const activeFile =
    ANDROID_CODEBASE.find((f) => f.path === selectedPath) ?? filteredFiles[0] ?? ANDROID_CODEBASE[0];

  const fileName = activeFile.path.split('/').pop() || activeFile.path;

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(activeFile.content);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      setCopied(false);
    }
  };

  const handleDownloadSingle = () => {
    const blob = new Blob([activeFile.content], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = fileName;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const handleDownloadZip = async () => {
    setDownloading(true);
    try {
      await downloadAndroidProjectZip();
    } finally {
      setDownloading(false);
    }
  };

  return (
    <div className="space-y-5 animate-settle">
      <div className="flex flex-col gap-4 rounded-3xl border border-[#E5E8E4] bg-white p-6 md:flex-row md:items-center md:justify-between dark:border-[#262E2A] dark:bg-[#171C1A]">
        <div className="max-w-2xl">
          <h1 className="text-xl font-bold tracking-tight text-[#141A18] dark:text-[#ECF0EE]">
            Android Kotlin &amp; Jetpack Compose Source
          </h1>
          <p className="mt-1.5 text-sm leading-relaxed text-[#525E58] dark:text-[#A4B0AA]">
            Complete {ANDROID_CODEBASE.length}-file Android Studio project using Kotlin, Compose,
            Material 3, Hilt, Room, DataStore, WorkManager, Firebase Spark (Free), and JUnit tests.
          </p>
        </div>

        <button
          type="button"
          onClick={handleDownloadZip}
          disabled={downloading}
          className="inline-flex h-11 items-center gap-2 rounded-xl bg-[#1F6F5B] px-5 text-sm font-semibold text-white hover:bg-[#175949] disabled:opacity-60 dark:bg-[#4DB69A] dark:text-[#0F1211] dark:hover:bg-[#64C4AA] transition-colors whitespace-nowrap shrink-0"
        >
          <FolderArchive className="h-4 w-4" aria-hidden="true" />
          {downloading ? 'Preparing ZIP...' : 'Download Android Project (.zip)'}
        </button>
      </div>

      {/* Group Filter Bar */}
      <div className="flex flex-wrap items-center gap-1.5">
        <button
          type="button"
          onClick={() => setGroupFilter('ALL')}
          className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
            groupFilter === 'ALL'
              ? 'bg-[#141A18] text-white dark:bg-[#ECF0EE] dark:text-[#0F1211]'
              : 'bg-[#ECEFED] text-[#525E58] hover:text-[#141A18] dark:bg-[#1E2522] dark:text-[#98A49E] dark:hover:text-[#ECF0EE]'
          }`}
        >
          All ({ANDROID_CODEBASE.length})
        </button>
        {CODE_GROUPS.map((group) => (
          <button
            key={group}
            type="button"
            onClick={() => setGroupFilter(group)}
            className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
              groupFilter === group
                ? 'bg-[#141A18] text-white dark:bg-[#ECF0EE] dark:text-[#0F1211]'
                : 'bg-[#ECEFED] text-[#525E58] hover:text-[#141A18] dark:bg-[#1E2522] dark:text-[#98A49E] dark:hover:text-[#ECF0EE]'
            }`}
          >
            {group}
          </button>
        ))}
      </div>

      {/* File Tree + Viewer */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        <aside className="rounded-3xl border border-[#E5E8E4] bg-white p-4 lg:col-span-4 dark:border-[#262E2A] dark:bg-[#171C1A]">
          <div className="relative">
            <Search
              className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#66726D] dark:text-[#8E9B95]"
              aria-hidden="true"
            />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search Kotlin files..."
              aria-label="Search Android Kotlin source files"
              className="h-10 w-full rounded-xl border border-[#DCE2DE] bg-[#FAFBF9] pl-9 pr-3 text-sm text-[#141A18] placeholder:text-[#7A8781] focus:border-[#1F6F5B] focus:bg-white focus:outline-none dark:border-[#2E3834] dark:bg-[#121614] dark:text-[#ECF0EE] dark:focus:border-[#4DB69A]"
            />
          </div>

          <ul className="thin-scroll mt-3 max-h-[540px] space-y-1 overflow-y-auto pr-1">
            {filteredFiles.length === 0 ? (
              <li className="px-3 py-6 text-center text-xs text-[#5A6560] dark:text-[#98A49E]">
                No matching files.
              </li>
            ) : (
              filteredFiles.map((file) => {
                const isActive = file.path === activeFile.path;
                const shortName = file.path.split('/').pop() || file.path;
                return (
                  <li key={file.path}>
                    <button
                      type="button"
                      onClick={() => setSelectedPath(file.path)}
                      className={`flex w-full items-start gap-2.5 rounded-xl px-3 py-2.5 text-left transition-colors ${
                        isActive
                          ? 'bg-[#EEF6F3] text-[#175949] dark:bg-[#1B2E29] dark:text-[#7CD8BE]'
                          : 'text-[#35403C] hover:bg-[#F4F7F5] dark:text-[#C7D1CC] dark:hover:bg-[#1E2522]'
                      }`}
                    >
                      <FileCode2 className="mt-0.5 h-4 w-4 shrink-0 opacity-75" aria-hidden="true" />
                      <span className="min-w-0">
                        <span className="block truncate text-xs font-semibold">{shortName}</span>
                        <span className="block truncate text-[11px] opacity-75">{file.group}</span>
                      </span>
                    </button>
                  </li>
                );
              })
            )}
          </ul>
        </aside>

        <section className="flex flex-col overflow-hidden rounded-3xl border border-[#222926] bg-[#111514] text-[#E6ECE9] lg:col-span-8">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#222A26] px-5 py-3.5">
            <div className="min-w-0">
              <h2 className="truncate font-mono text-xs font-semibold text-[#ECF0EE]">
                {activeFile.path}
              </h2>
              <p className="mt-0.5 truncate text-[11px] text-[#90A099]">{activeFile.summary}</p>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={handleCopy}
                className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[#1D2522] px-3 text-xs font-medium text-[#DCE5E0] hover:bg-[#27322E] transition-colors"
              >
                {copied ? <Check className="h-3.5 w-3.5 text-[#4DB69A]" /> : <Copy className="h-3.5 w-3.5" />}
                {copied ? 'Copied' : 'Copy'}
              </button>
              <button
                type="button"
                onClick={handleDownloadSingle}
                className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[#1D2522] px-3 text-xs font-medium text-[#DCE5E0] hover:bg-[#27322E] transition-colors"
              >
                <Download className="h-3.5 w-3.5" />
                Save File
              </button>
            </div>
          </div>

          <pre className="thin-scroll max-h-[560px] flex-1 overflow-auto p-5 font-mono text-[12px] leading-relaxed text-[#D8E2DD] select-text">
            <code>{activeFile.content}</code>
          </pre>
        </section>
      </div>
    </div>
  );
}
