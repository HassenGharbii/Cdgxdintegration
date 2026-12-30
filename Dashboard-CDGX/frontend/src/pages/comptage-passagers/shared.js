// Shared by the counting pages: every Jetson (backend/jetsons.json) with its
// cameras and counts, plus small helpers.
import { useEffect, useState } from 'react';
import { API_URL } from '../../config';

export const COUNTING_API = `${API_URL}/api/comptage-passagers`;

export function useJetsons(pollMs = 5000) {
  const [jetsons, setJetsons] = useState([]);
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState(null);

  const refresh = async () => {
    try {
      const json = await (await fetch(`${COUNTING_API}/jetsons`)).json();
      if (json.success) {
        setJetsons(json.data);
        setError(null);
      } else {
        setError(json.error);
      }
    } catch {
      setError('Backend du dashboard injoignable');
    } finally {
      setLoaded(true);
    }
  };

  useEffect(() => {
    refresh();
    const i = setInterval(refresh, pollMs);
    return () => clearInterval(i);
  }, [pollMs]);

  return { jetsons, loaded, error, refresh };
}

export const trainOf = (j) => j.train || '—';

export const trainsOf = (jetsons) =>
  [...new Set(jetsons.map(trainOf))].sort((a, b) => a.localeCompare(b, 'fr', { numeric: true }));

export const sumCounts = (instances) =>
  instances.reduce(
    (acc, i) => ({
      in: acc.in + (i.counts?.in_count ?? 0),
      out: acc.out + (i.counts?.out_count ?? 0),
      current: acc.current + (i.counts?.current ?? 0),
      total: acc.total + (i.counts?.total ?? 0),
      running: acc.running + (i.status === 'running' ? 1 : 0),
      cameras: acc.cameras + 1,
    }),
    { in: 0, out: 0, current: 0, total: 0, running: 0, cameras: 0 }
  );

export const fmtDate = (v) => {
  if (!v) return '—';
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? String(v) : d.toLocaleString('fr-FR');
};

// CSV for Excel (French locale): ';' separator and a UTF-8 BOM.
export function downloadCsv(filename, header, rows) {
  const cell = (v) => {
    const s = v == null ? '' : String(v);
    return /[;"\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const text = [header, ...rows].map((r) => r.map(cell).join(';')).join('\r\n');
  const url = URL.createObjectURL(new Blob(['﻿' + text], { type: 'text/csv;charset=utf-8' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

export const stamp = () => new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-');
