'use client';

import { useState } from 'react';
import { UploadCloud, X } from 'lucide-react';
import { apiFetch } from '@/lib/api';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { ErrorBanner, SuccessBanner } from '@/components/ui/states';

interface ImportResult {
  total: number;
  created: number;
  updated: number;
  errors: Array<{ row: number; message: string }>;
  invitations?: Array<{ email: string; fullName: string; emailDelivered: boolean; activationLink?: string }>;
}

export function CsvImportModal({
  title,
  endpoint,
  templateHint,
  onClose,
  onSuccess,
}: {
  title: string;
  endpoint: string;
  templateHint: string;
  onClose: () => void;
  onSuccess: () => void;
}) {
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<ImportResult | null>(null);

  async function handleUpload(e: React.FormEvent) {
    e.preventDefault();
    if (!file) return;
    setError(null);
    setBusy(true);
    try {
      const form = new FormData();
      form.append('file', file);
      const res = await apiFetch<ImportResult>(endpoint, {
        method: 'POST',
        body: form,
      });
      setResult(res);
      onSuccess();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
      <Card className="w-full max-w-lg p-6 space-y-4">
        <div className="flex items-center justify-between">
          <h2 className="font-headline text-[18px] font-semibold text-[#1B1B1E]">{title}</h2>
          <button
            type="button"
            onClick={onClose}
            className="p-1 rounded hover:bg-[#F5F3F6]"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <p className="text-[13px] text-[#44474E]">
          Upload a <code className="font-mono">.csv</code> or{' '}
          <code className="font-mono">.xlsx</code> spreadsheet. Expected columns:{' '}
          <span className="font-mono text-[12px] text-[#0F274A]">{templateHint}</span>
        </p>

        {error && <ErrorBanner message={error} />}
        {result && (
          <div className="space-y-3">
            <SuccessBanner
              title="Import Completed"
              message={`Processed ${result.total} rows: ${result.created} created, ${result.updated} updated, ${result.errors.length} skipped.`}
            />
            {result.invitations?.some((inv) => inv.activationLink) && <div className="max-h-48 overflow-y-auto border border-[#CBD5E1] bg-[#F8FAFC] p-3 text-xs space-y-2"><p className="font-semibold text-[#0F274A]">Email was not sent. Share these single-use links through an approved channel:</p>{result.invitations.filter((inv) => inv.activationLink).map((inv) => <p key={inv.email} className="break-all"><span className="font-semibold">{inv.fullName} ({inv.email}): </span><a className="text-[#1D4ED8] underline" href={inv.activationLink}>{inv.activationLink}</a></p>)}</div>}
            {result.errors.length > 0 && <ul className="max-h-32 overflow-y-auto border border-[#FCD34D] bg-[#FFFBEB] p-3 text-xs text-[#78350F]">{result.errors.map((row) => <li key={row.row}>Row {row.row}: {row.message}</li>)}</ul>}
          </div>
        )}

        <form onSubmit={handleUpload} className="space-y-4">
          <label className="flex flex-col items-center justify-center gap-2 rounded-[12px] border-2 border-dashed border-[#C4C6CF] bg-[#FAF9FC] p-6 cursor-pointer hover:border-[#0F274A]">
            <UploadCloud className="h-7 w-7 text-[#0F274A]" />
            <span className="text-[13px] font-semibold text-[#1B1B1E]">
              {file ? file.name : 'Choose CSV or Excel file'}
            </span>
            <input
              type="file"
              accept=".csv,.xlsx,.xls"
              onChange={(e) => setFile(e.target.files?.[0] ?? null)}
              className="hidden"
            />
          </label>

          <div className="flex justify-end gap-2.5">
            <Button variant="secondary" onClick={onClose}>
              Close
            </Button>
            <Button type="submit" disabled={!file} loading={busy}>
              Upload &amp; Import
            </Button>
          </div>
        </form>
      </Card>
    </div>
  );
}
