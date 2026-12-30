import React, { useEffect, useState } from 'react';
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome';
import {
  faUsers,
  faArrowRightToBracket,
  faArrowRightFromBracket,
  faVideo,
  faTrain,
  faServer,
  faPlay,
  faStop,
  faTriangleExclamation,
} from '@fortawesome/free-solid-svg-icons';

import { API_URL } from '../../config';
import DashboardShell from '../../components/dashboard/DashboardShell';
import ChartCard from '../../components/dashboard/ChartCard';
import StatTile from '../../components/dashboard/StatTile';

// One call returns every Jetson (from backend/jetsons.json) with its cameras,
// counts and train state; the backend queries them in parallel.
const JETSONS_POLL_MS = 3000;

const authHeaders = () => {
  const token = localStorage.getItem('token');
  return token ? { Authorization: `Bearer ${token}` } : {};
};

const instanceUrl = (jetsonId, instanceId) =>
  `${API_URL}/api/comptage-passagers/jetsons/${encodeURIComponent(jetsonId)}/instances/${encodeURIComponent(instanceId)}`;

const sumCounts = (instances) =>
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

const Pill = ({ ok, children, t }) => (
  <span
    className="inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-[11px] font-semibold"
    style={{
      background: ok ? 'rgba(31,157,85,0.15)' : 'rgba(192,57,43,0.15)',
      color: ok ? t.goodText : t.criticalText,
    }}
  >
    {children}
  </span>
);

const InstanceRow = ({ jetsonId, inst, t, onChanged }) => {
  const [busy, setBusy] = useState(false);
  const [showVideo, setShowVideo] = useState(false);
  const counting = inst.counting;

  const toggle = async () => {
    setBusy(true);
    try {
      await fetch(`${instanceUrl(jetsonId, inst.id)}/${counting ? 'stop' : 'start'}`, {
        method: 'POST',
        headers: authHeaders(),
      });
      onChanged();
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <tr className="border-t" style={{ borderColor: t.border }}>
        <td className="py-2.5 pr-3 font-medium" style={{ color: t.inkPrimary }}>{inst.name}</td>
        <td className="py-2.5 pr-3" style={{ color: t.inkSecondary }}>{inst.status}</td>
        <td className="py-2.5 pr-3">
          <span
            className="rounded-full px-2 py-0.5 text-[11px] font-semibold"
            style={{
              background: counting ? 'rgba(31,157,85,0.15)' : t.seriesTrack,
              color: counting ? t.goodText : t.inkMuted,
            }}
          >
            {counting ? 'Comptage actif' : 'En pause'}
          </span>
        </td>
        <td className="py-2.5 pr-3 text-right" style={{ color: t.inkPrimary }}>{inst.counts.in_count}</td>
        <td className="py-2.5 pr-3 text-right" style={{ color: t.inkPrimary }}>{inst.counts.out_count}</td>
        <td className="py-2.5 pr-3 text-right" style={{ color: t.inkPrimary }}>{inst.counts.current}</td>
        <td className="py-2.5 pr-3 text-right font-semibold" style={{ color: t.inkPrimary }}>{inst.counts.total}</td>
        <td className="py-2.5 text-right">
          <div className="inline-flex gap-1.5">
            <button
              onClick={() => setShowVideo((v) => !v)}
              className="inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-[11px] font-semibold"
              style={{ background: t.cardSoft, color: t.inkSecondary }}
            >
              <FontAwesomeIcon icon={faVideo} className="text-[10px]" />
              {showVideo ? 'Masquer' : 'Vidéo'}
            </button>
            <button
              onClick={toggle}
              disabled={busy}
              className="inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-[11px] font-semibold transition-opacity disabled:opacity-50"
              style={{
                background: counting ? 'rgba(192,57,43,0.12)' : 'rgba(47,111,237,0.12)',
                color: counting ? t.criticalText : t.series,
              }}
            >
              <FontAwesomeIcon icon={counting ? faStop : faPlay} className="text-[10px]" />
              {counting ? 'Stop' : 'Start'}
            </button>
          </div>
        </td>
      </tr>
      {showVideo && (
        <tr>
          <td colSpan={8} className="pb-3">
            {/* Only loaded on demand: one live stream per open row, through the backend. */}
            <img
              src={`${instanceUrl(jetsonId, inst.id)}/stream`}
              alt={inst.name}
              className="max-h-64 rounded-lg"
              style={{ background: t.cardSoft }}
            />
          </td>
        </tr>
      )}
    </>
  );
};

const JetsonSection = ({ jetson, t, onChanged }) => {
  const s = sumCounts(jetson.instances);
  const st = jetson.train_state;
  const ts = st?.train_state ?? {};
  const topo = st?.topology ?? {};

  return (
    <div className="rounded-xl border p-4" style={{ borderColor: t.border, background: t.cardSoft }}>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <span className="inline-flex items-center gap-2 text-sm font-semibold" style={{ color: t.inkPrimary }}>
          <FontAwesomeIcon icon={faServer} style={{ color: t.inkMuted }} />
          {jetson.name}
        </span>
        <span className="font-mono text-xs" style={{ color: t.inkSecondary }}>{jetson.ip}</span>
        {jetson.voiture && (
          <span className="text-xs" style={{ color: t.inkSecondary }}>
            Voiture <strong style={{ color: t.inkPrimary }}>{jetson.voiture}</strong>
          </span>
        )}
        <Pill ok={jetson.online} t={t}>{jetson.online ? 'En ligne' : 'Injoignable'}</Pill>
        {jetson.note && (
          <span
            className="inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-[11px] font-semibold"
            style={{ background: 'rgba(250,178,25,0.15)', color: t.warningText }}
          >
            <FontAwesomeIcon icon={faTriangleExclamation} className="text-[10px]" />
            {jetson.note}
          </span>
        )}
        {jetson.online && (
          <span className="text-xs" style={{ color: t.inkSecondary }}>
            Caméras <strong style={{ color: t.inkPrimary }}>{s.running} / {s.cameras}</strong>
            {' · '}Montées <strong style={{ color: t.inkPrimary }}>{s.in}</strong>
            {' · '}Descentes <strong style={{ color: t.inkPrimary }}>{s.out}</strong>
            {' · '}Total <strong style={{ color: t.inkPrimary }}>{s.total}</strong>
          </span>
        )}
      </div>

      {st && (st.train_state || st.topology) && (
        <div className="mt-2 flex flex-wrap items-center gap-x-6 gap-y-1 text-xs" style={{ color: t.inkSecondary }}>
          <Pill ok={Boolean(st.counting_active)} t={t}>
            <FontAwesomeIcon icon={faTrain} />
            Comptage {st.counting_active ? 'ACTIF' : 'inactif'} (FR-001)
          </Pill>
          <span>Station : <strong style={{ color: t.inkPrimary }}>{topo.stop_label ?? '—'}</strong></span>
          <span>Destination : <strong style={{ color: t.inkPrimary }}>{topo.destination_label ?? '—'}</strong></span>
          <span>
            Vitesse : <strong style={{ color: t.inkPrimary }}>
              {ts.speed_kmh != null ? `${Number(ts.speed_kmh).toFixed(1)} km/h` : '—'}
            </strong>
          </span>
          <span>Cabine active : <strong style={{ color: t.inkPrimary }}>{ts.cab_active ? ts.active_cab_id : 'non'}</strong></span>
        </div>
      )}

      <div className="mt-3">
        {!jetson.online ? (
          <p className="text-sm" style={{ color: t.inkMuted }}>
            Serveur IA injoignable depuis le dashboard (réseau ou Jetson éteint).
          </p>
        ) : jetson.instances.length === 0 ? (
          <p className="text-sm" style={{ color: t.inkMuted }}>Aucune caméra de comptage créée sur ce Jetson.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-[11px] font-semibold uppercase tracking-wide" style={{ color: t.inkMuted }}>
                  <th className="pb-2 pr-3">Caméra</th>
                  <th className="pb-2 pr-3">Statut</th>
                  <th className="pb-2 pr-3">Comptage</th>
                  <th className="pb-2 pr-3 text-right">In</th>
                  <th className="pb-2 pr-3 text-right">Out</th>
                  <th className="pb-2 pr-3 text-right">Présents</th>
                  <th className="pb-2 pr-3 text-right">Total</th>
                  <th className="pb-2 text-right">Action</th>
                </tr>
              </thead>
              <tbody>
                {jetson.instances.map((inst) => (
                  <InstanceRow key={inst.id} jetsonId={jetson.id} inst={inst} t={t} onChanged={onChanged} />
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
};

const VueEnsemble = () => {
  const [jetsons, setJetsons] = useState([]);
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState(null);
  const [trainFilter, setTrainFilter] = useState('all');

  const refresh = async () => {
    try {
      const res = await fetch(`${API_URL}/api/comptage-passagers/jetsons`);
      const json = await res.json();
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
    const i = setInterval(refresh, JETSONS_POLL_MS);
    return () => clearInterval(i);
  }, []);

  const trains = [...new Set(jetsons.map((j) => j.train || '—'))].sort((a, b) =>
    a.localeCompare(b, 'fr', { numeric: true })
  );
  const visible = trainFilter === 'all' ? jetsons : jetsons.filter((j) => (j.train || '—') === trainFilter);
  const totals = sumCounts(visible.flatMap((j) => j.instances));
  const online = visible.filter((j) => j.online).length;
  const visibleTrains = trains.filter((tr) => trainFilter === 'all' || tr === trainFilter);

  return (
    <DashboardShell title="Vue d'ensemble" subtitle="Comptage passagers · tous les trains et serveurs IA">
      {(t) => (
        <>
          {error && (
            <div
              className="flex items-center gap-2.5 rounded-xl border px-4 py-3 text-xs font-semibold"
              style={{ borderColor: t.critical, color: t.criticalText, background: t.cardSoft }}
            >
              <FontAwesomeIcon icon={faTriangleExclamation} />
              {error}
            </div>
          )}

          {!loaded ? (
            <div className="flex flex-col items-center justify-center gap-3 py-24">
              <div className="h-10 w-10 animate-spin rounded-full border-2 border-transparent" style={{ borderTopColor: t.series, borderRightColor: t.series }} />
              <p className="text-sm" style={{ color: t.inkMuted }}>Chargement du comptage…</p>
            </div>
          ) : (
            <>
              {/* KPI row: totals of the selected train(s) */}
              <div className="grid grid-cols-1 gap-4 fade-up sm:grid-cols-2 xl:grid-cols-5">
                <StatTile label="Total comptés" value={totals.total} icon={faUsers} t={t} />
                <StatTile label="Montées" value={totals.in} icon={faArrowRightToBracket} iconColor={t.goodText} t={t} />
                <StatTile label="Descentes" value={totals.out} icon={faArrowRightFromBracket} t={t} />
                <StatTile label="Caméras actives" value={totals.running} unit={`/ ${totals.cameras}`} icon={faVideo} t={t} />
                <StatTile label="Serveurs IA en ligne" value={online} unit={`/ ${visible.length}`} icon={faServer} t={t} />
              </div>

              {/* Train filter */}
              <div className="flex flex-wrap items-center gap-2 fade-up-1">
                {['all', ...trains].map((tr) => {
                  const active = trainFilter === tr;
                  return (
                    <button
                      key={tr}
                      onClick={() => setTrainFilter(tr)}
                      className="rounded-full border px-3 py-1 text-xs font-semibold"
                      style={{
                        borderColor: active ? t.series : t.border,
                        background: active ? t.seriesTrack : t.card,
                        color: active ? t.series : t.inkSecondary,
                      }}
                    >
                      {tr === 'all' ? 'Tous les trains' : `Train ${tr}`}
                    </button>
                  );
                })}
              </div>

              {jetsons.length === 0 && (
                <p className="text-sm" style={{ color: t.inkMuted }}>
                  Aucun serveur IA configuré (backend/jetsons.json).
                </p>
              )}

              {/* One card per train, one block per Jetson */}
              {visibleTrains.map((tr) => {
                const list = jetsons.filter((j) => (j.train || '—') === tr);
                const s = sumCounts(list.flatMap((j) => j.instances));
                return (
                  <ChartCard
                    key={tr}
                    title={`Train ${tr}`}
                    subtitle={`${list.filter((j) => j.online).length} / ${list.length} serveur(s) IA en ligne · ${s.running} / ${s.cameras} caméras actives · ${s.total} comptés`}
                    t={t}
                    className="fade-up-2"
                  >
                    <div className="flex flex-col gap-3">
                      {list.map((j) => (
                        <JetsonSection key={j.id} jetson={j} t={t} onChanged={refresh} />
                      ))}
                    </div>
                  </ChartCard>
                );
              })}
            </>
          )}
        </>
      )}
    </DashboardShell>
  );
};

export default VueEnsemble;
