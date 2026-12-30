import React, { useEffect, useState } from 'react';
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome';
import {
  faUsers,
  faArrowRightToBracket,
  faArrowRightFromBracket,
  faPersonShelter,
  faTriangleExclamation,
  faVideo,
} from '@fortawesome/free-solid-svg-icons';
import DashboardShell from '../../components/dashboard/DashboardShell';
import ChartCard from '../../components/dashboard/ChartCard';
import StatTile from '../../components/dashboard/StatTile';
import { COUNTING_API, useJetsons, trainOf, fmtDate } from './shared';

const EVENTS_POLL_MS = 5000;

const Select = ({ value, onChange, children, t }) => (
  <select
    value={value}
    onChange={(e) => onChange(e.target.value)}
    className="rounded-lg border px-3 py-1.5 text-sm"
    style={{ borderColor: t.border, background: t.card, color: t.inkPrimary }}
  >
    {children}
  </select>
);

// Crossings grouped per hour (local time), oldest hour first.
const perHour = (events) => {
  const map = new Map();
  events.forEach((e) => {
    const d = new Date(e.timestamp);
    if (Number.isNaN(d.getTime())) return;
    d.setMinutes(0, 0, 0);
    const k = d.getTime();
    const row = map.get(k) || { hour: d, in: 0, out: 0 };
    row[e.direction === 'in' ? 'in' : 'out'] += 1;
    map.set(k, row);
  });
  return [...map.values()].sort((a, b) => a.hour - b.hour);
};

const AnalyseCamera = () => {
  const { jetsons, loaded, error } = useJetsons();
  const [jid, setJid] = useState('');
  const [cid, setCid] = useState('');
  const [events, setEvents] = useState([]);
  const [eventsError, setEventsError] = useState(null);
  const [showVideo, setShowVideo] = useState(false);

  const online = jetsons.filter((j) => j.online);
  const jetson = jetsons.find((j) => j.id === jid);
  const camera = jetson?.instances.find((i) => i.id === cid);

  // Default selection: first online Jetson, its first camera.
  useEffect(() => {
    if (!jetson && online.length) setJid(online[0].id);
  }, [jetsons]);
  useEffect(() => {
    if (jetson && !camera) setCid(jetson.instances[0]?.id || '');
  }, [jetson, camera]);

  useEffect(() => {
    setEvents([]);
    setShowVideo(false);
    if (!jid || !cid) return undefined;
    const load = async () => {
      try {
        const url = `${COUNTING_API}/jetsons/${encodeURIComponent(jid)}/instances/${encodeURIComponent(cid)}/events`;
        const json = await (await fetch(url)).json();
        if (json.success) {
          setEvents(json.data);
          setEventsError(null);
        } else {
          setEventsError(json.error);
        }
      } catch {
        setEventsError('Backend du dashboard injoignable');
      }
    };
    load();
    const i = setInterval(load, EVENTS_POLL_MS);
    return () => clearInterval(i);
  }, [jid, cid]);

  const hours = perHour(events);
  const maxHour = Math.max(1, ...hours.map((h) => Math.max(h.in, h.out)));
  const latest = [...events].sort((a, b) => String(b.timestamp).localeCompare(String(a.timestamp))).slice(0, 50);

  return (
    <DashboardShell title="Analyse par caméra" subtitle="Comptage passagers · détail par point de comptage">
      {(t) => (
        <>
          {(error || eventsError) && (
            <div
              className="flex items-center gap-2.5 rounded-xl border px-4 py-3 text-xs font-semibold"
              style={{ borderColor: t.critical, color: t.criticalText, background: t.cardSoft }}
            >
              <FontAwesomeIcon icon={faTriangleExclamation} />
              {error || eventsError}
            </div>
          )}

          {/* Selection */}
          <div className="flex flex-wrap items-center gap-3 fade-up">
            <span className="text-xs font-semibold" style={{ color: t.inkMuted }}>Serveur IA</span>
            <Select value={jid} onChange={(v) => { setJid(v); setCid(''); }} t={t}>
              {jetsons.map((j) => (
                <option key={j.id} value={j.id} disabled={!j.online}>
                  Train {trainOf(j)} · {j.name}{j.online ? '' : ' (injoignable)'}
                </option>
              ))}
            </Select>
            <span className="text-xs font-semibold" style={{ color: t.inkMuted }}>Caméra</span>
            <Select value={cid} onChange={setCid} t={t}>
              {(jetson?.instances || []).map((i) => (
                <option key={i.id} value={i.id}>{i.name}</option>
              ))}
            </Select>
          </div>

          {!loaded ? (
            <p className="text-sm" style={{ color: t.inkMuted }}>Chargement…</p>
          ) : !camera ? (
            <p className="text-sm" style={{ color: t.inkMuted }}>
              {online.length === 0 ? 'Aucun serveur IA joignable.' : 'Aucune caméra de comptage sur ce serveur IA.'}
            </p>
          ) : (
            <>
              <div className="grid grid-cols-1 gap-4 fade-up-1 sm:grid-cols-2 xl:grid-cols-4">
                <StatTile label="Total comptés" value={camera.counts.total} icon={faUsers} t={t} />
                <StatTile label="Montées" value={camera.counts.in_count} icon={faArrowRightToBracket} iconColor={t.goodText} t={t} />
                <StatTile label="Descentes" value={camera.counts.out_count} icon={faArrowRightFromBracket} t={t} />
                <StatTile label="Présents" value={camera.counts.current} icon={faPersonShelter} t={t} />
              </div>

              <ChartCard
                title={camera.name}
                subtitle={`${jetson.name} · ${jetson.ip} · statut ${camera.status} · ${camera.counting ? 'comptage actif' : 'comptage en pause'}`}
                t={t}
                className="fade-up-2"
                action={
                  <button
                    onClick={() => setShowVideo((v) => !v)}
                    className="inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-[11px] font-semibold"
                    style={{ background: t.cardSoft, color: t.inkSecondary }}
                  >
                    <FontAwesomeIcon icon={faVideo} className="text-[10px]" />
                    {showVideo ? 'Masquer la vidéo' : 'Voir la vidéo'}
                  </button>
                }
              >
                {showVideo && (
                  <img
                    src={`${COUNTING_API}/jetsons/${encodeURIComponent(jid)}/instances/${encodeURIComponent(cid)}/stream`}
                    alt={camera.name}
                    className="mb-4 max-h-80 rounded-lg"
                    style={{ background: t.cardSoft }}
                  />
                )}
                {camera.error_message && (
                  <p className="mb-3 text-xs" style={{ color: t.criticalText }}>Erreur caméra : {camera.error_message}</p>
                )}

                <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide" style={{ color: t.inkMuted }}>
                  Passages par heure (montées / descentes)
                </h3>
                {hours.length === 0 ? (
                  <p className="text-sm" style={{ color: t.inkMuted }}>Aucun passage enregistré récemment.</p>
                ) : (
                  <div className="flex flex-col gap-1.5">
                    {hours.map((h) => (
                      <div key={h.hour.getTime()} className="grid grid-cols-[110px_1fr] items-center gap-3 text-xs">
                        <span style={{ color: t.inkSecondary }}>
                          {h.hour.toLocaleString('fr-FR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}
                        </span>
                        <div className="flex flex-col gap-0.5">
                          <div className="flex items-center gap-2">
                            <div className="h-2 rounded" style={{ width: `${(h.in / maxHour) * 100}%`, minWidth: 2, background: t.good }} />
                            <span style={{ color: t.inkPrimary }}>{h.in}</span>
                          </div>
                          <div className="flex items-center gap-2">
                            <div className="h-2 rounded" style={{ width: `${(h.out / maxHour) * 100}%`, minWidth: 2, background: t.series }} />
                            <span style={{ color: t.inkPrimary }}>{h.out}</span>
                          </div>
                        </div>
                      </div>
                    ))}
                    <p className="mt-1 text-[11px]" style={{ color: t.inkMuted }}>
                      <span style={{ color: t.goodText }}>■</span> montées &nbsp; <span style={{ color: t.series }}>■</span> descentes
                      · d'après les derniers passages gardés en mémoire par le serveur IA
                    </p>
                  </div>
                )}
              </ChartCard>

              <ChartCard title="Derniers passages" subtitle={`${latest.length} plus récents`} t={t} className="fade-up-3">
                {latest.length === 0 ? (
                  <p className="text-sm" style={{ color: t.inkMuted }}>Aucun passage.</p>
                ) : (
                  <div className="max-h-96 overflow-y-auto">
                    <table className="w-full text-sm">
                      <thead>
                        <tr className="text-left text-[11px] font-semibold uppercase tracking-wide" style={{ color: t.inkMuted }}>
                          <th className="pb-2 pr-3">Heure</th>
                          <th className="pb-2 pr-3">Sens</th>
                          <th className="pb-2">Piste</th>
                        </tr>
                      </thead>
                      <tbody>
                        {latest.map((e) => (
                          <tr key={e.id} className="border-t" style={{ borderColor: t.border }}>
                            <td className="py-1.5 pr-3" style={{ color: t.inkSecondary }}>{fmtDate(e.timestamp)}</td>
                            <td className="py-1.5 pr-3 font-semibold" style={{ color: e.direction === 'in' ? t.goodText : t.series }}>
                              {e.direction === 'in' ? 'Montée' : 'Descente'}
                            </td>
                            <td className="py-1.5" style={{ color: t.inkMuted }}>#{e.track_id}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </ChartCard>
            </>
          )}
        </>
      )}
    </DashboardShell>
  );
};

export default AnalyseCamera;
