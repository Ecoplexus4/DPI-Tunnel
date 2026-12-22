import { useMemo, useRef, useState } from 'react';
import {
  Check,
  Copy,
  Download,
  FileCode2,
  FolderArchive,
  Upload,
} from 'lucide-react';
import type { VpnConfigState } from '../types/vpn';
import {
  exportAndroidProjectZip,
  generateAndroidProjectFiles,
} from '../utils/androidCodeGen';

interface AndroidCodeViewProps {
  state: VpnConfigState;
  onImportConfig: (next: VpnConfigState) => void;
}

export function AndroidCodeView({ state, onImportConfig }: AndroidCodeViewProps) {
  const importRef = useRef<HTMLInputElement>(null);
  const files = useMemo(() => generateAndroidProjectFiles(state), [state]);
  const [selectedPath, setSelectedPath] = useState(files[0].path);
  const [copied, setCopied] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [notice, setNotice] = useState('');

  const activeFile = files.find((f) => f.path === selectedPath) || files[0];

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(activeFile.content);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // Clipboard blocked
    }
  };

  const handleDownloadFile = () => {
    const blob = new Blob([activeFile.content], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = activeFile.label;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  const handleDownloadZip = async () => {
    setExporting(true);
    try {
      await exportAndroidProjectZip(state);
      setNotice('Downloaded packetbridge-android-vpn.zip with your live Kotlin configuration.');
    } catch {
      setNotice('Could not generate zip archive.');
    } finally {
      setExporting(false);
    }
  };

  const handleExportJson = () => {
    const blob = new Blob([JSON.stringify(state, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'packetbridge-config.json';
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    setNotice('Exported configuration backup JSON.');
  };

  const handleImportJson = (file: File | undefined) => {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const parsed = JSON.parse(String(reader.result || '{}')) as VpnConfigState;
        if (!parsed.profiles || !parsed.dns || !parsed.quic) {
          throw new Error('Missing sections');
        }
        onImportConfig(parsed);
        setNotice(`Restored configuration from ${file.name}.`);
      } catch {
        setNotice('Invalid PacketBridge configuration JSON file.');
      }
    };
    reader.readAsText(file);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
        <div>
          <h2 className="text-xl font-semibold tracking-tight text-slate-900 dark:text-slate-100">
            Android VpnService Source Export
          </h2>
          <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
            Every change in your profiles, hosts rules, exclusions, split tunneling, DNS, and QUIC policy regenerates these Kotlin source files in real time.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <input
            ref={importRef}
            type="file"
            accept=".json"
            onChange={(e) => {
              handleImportJson(e.target.files?.[0]);
              e.target.value = '';
            }}
            className="hidden"
          />
          <button
            type="button"
            onClick={() => importRef.current?.click()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#131922] px-3 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
          >
            <Upload className="h-3.5 w-3.5" />
            <span>Import JSON</span>
          </button>
          <button
            type="button"
            onClick={handleExportJson}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#131922] px-3 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
          >
            <Download className="h-3.5 w-3.5" />
            <span>Backup JSON</span>
          </button>
          <button
            type="button"
            onClick={handleDownloadZip}
            disabled={exporting}
            className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 hover:bg-teal-800 dark:bg-teal-500 dark:text-slate-950 dark:hover:bg-teal-400 px-4 py-2 text-xs font-medium text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-60"
          >
            <FolderArchive className="h-3.5 w-3.5" />
            <span>{exporting ? 'Packaging...' : 'Download Android .zip'}</span>
          </button>
        </div>
      </div>

      {notice && (
        <div className="rounded-lg border border-teal-200 dark:border-teal-800 bg-teal-50/70 dark:bg-teal-950/30 px-4 py-2.5 text-xs text-teal-800 dark:text-teal-300">
          {notice}
        </div>
      )}

      <div className="grid grid-cols-1 xl:grid-cols-12 gap-4 items-start">
        {/* File Tree */}
        <div className="xl:col-span-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131922] divide-y divide-slate-100 dark:divide-slate-800/80 overflow-hidden">
          {files.map((file) => {
            const active = file.path === activeFile.path;
            return (
              <button
                key={file.path}
                type="button"
                onClick={() => setSelectedPath(file.path)}
                className={`w-full text-left px-4 py-3 transition-colors cursor-pointer ${
                  active
                    ? 'bg-teal-50/70 dark:bg-teal-950/30'
                    : 'hover:bg-slate-50 dark:hover:bg-slate-800/40'
                }`}
              >
                <div className="flex items-center gap-2 text-sm font-mono font-medium text-slate-900 dark:text-slate-100">
                  <FileCode2 className="h-3.5 w-3.5 text-teal-700 dark:text-teal-400 shrink-0" />
                  <span className="truncate">{file.label}</span>
                </div>
                <p className="mt-1 text-xs text-slate-500 dark:text-slate-400 line-clamp-2">
                  {file.description}
                </p>
              </button>
            );
          })}
        </div>

        {/* Code Viewer */}
        <div className="xl:col-span-8 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131922] overflow-hidden">
          <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-mono text-slate-600 dark:text-slate-300 truncate">
              {activeFile.path}
            </span>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={handleCopy}
                className="inline-flex items-center gap-1 rounded-md border border-slate-200 dark:border-slate-700 px-2.5 py-1 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
              >
                {copied ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <Copy className="h-3.5 w-3.5" />}
                <span>{copied ? 'Copied' : 'Copy'}</span>
              </button>
              <button
                type="button"
                onClick={handleDownloadFile}
                className="inline-flex items-center gap-1 rounded-md border border-slate-200 dark:border-slate-700 px-2.5 py-1 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
              >
                <Download className="h-3.5 w-3.5" />
                <span>Download</span>
              </button>
            </div>
          </div>

          <pre className="p-4 text-xs leading-relaxed font-mono text-slate-800 dark:text-slate-200 bg-slate-50/80 dark:bg-[#0B0F14] overflow-x-auto overflow-y-auto max-h-[620px] utility-scroll">
            {activeFile.content}
          </pre>
        </div>
      </div>
    </div>
  );
}
