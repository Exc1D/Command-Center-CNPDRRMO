import { useRef } from 'react';
import { Download, FileImage, FileText, Import } from 'lucide-react';

const buttonClass =
  'h-12 bg-surface-container-lowest border border-outline-variant/40 rounded-xl text-xs font-bold flex items-center justify-center gap-2';

/** The Review tab's "Import and export" menu: plan file in and out, plus map PNG and briefing PDF. */
export function PlanImportExport({
  onExportPlan,
  onImportPlan,
  onExportMap,
}: {
  onExportPlan: () => void;
  onImportPlan: (file: File) => void;
  onExportMap: (type: 'png' | 'pdf') => void;
}) {
  const fileInput = useRef<HTMLInputElement>(null);
  return (
    <details className="border-t border-outline-variant/35 pt-3">
      <summary className="min-h-12 cursor-pointer text-sm font-bold py-3">Import and export</summary>
      <div className="grid grid-cols-2 gap-2">
        <button onClick={onExportPlan} className={buttonClass}>
          <Download size={16} /> Plan file
        </button>
        <button onClick={() => fileInput.current?.click()} className={buttonClass}>
          <Import size={16} /> Import plan
        </button>
        <button onClick={() => onExportMap('png')} className={buttonClass}>
          <FileImage size={16} /> Map PNG
        </button>
        <button onClick={() => onExportMap('pdf')} className={buttonClass}>
          <FileText size={16} /> Briefing PDF
        </button>
      </div>
      <input
        ref={fileInput}
        type="file"
        accept=".cnplan,application/json"
        hidden
        onChange={event => {
          const file = event.target.files?.[0];
          // Clear the input so choosing the same file again still triggers a change.
          event.target.value = '';
          if (file) onImportPlan(file);
        }}
      />
    </details>
  );
}
