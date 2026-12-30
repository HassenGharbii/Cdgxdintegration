import React, { useEffect, useState } from 'react';
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome';
import { faTriangleExclamation, faBell, faHandPointer, faGears } from '@fortawesome/free-solid-svg-icons';
import DashboardShell from '../../components/dashboard/DashboardShell';
import ChartCard from '../../components/dashboard/ChartCard';
import StatTile from '../../components/dashboard/StatTile';
import { COUNTING_API, fmtDate } from './shared';

const POLL_MS = 10000;
export const CATEGORY_LABEL = { ALARM_HANDLE: "Poignée d'alarme", CALL_BUTTON: "Bouton d'appel" };

// Train alarms and equipment changes from every Jetson's mqtt-service.
export async function fetchCountingEvents({ from, to, limit = 300 }) {
  const qs = new URLSearchParams({ limit: String(limit) });
  if (from) qs.set('from', new Date(from).toISOString());
  if (to) qs.set('to', new Date(to).toISOString());
  const json = await (await fetch(`${COUNTING_API}/events?${qs}`)).json();
  if (!json.success) throw new Error(json.error || 'Erreur');
  return json.data;
}

const Evenements = () => {
  const [data, setData] = useState({ alarms: [], equipment: [], unreachable: [] });
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState(null);
  const [train, setTrain] = useState('all');
  const [kind, setKind] = useState('all');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');

  useEffect(() => {
    const load = async () => {
      try {
        setData(await fetchCountingEvents({ from, to }));
        setError(null);
      } catch {
        setError('Backend du dashboard injoignable');
      } finally {
        setLoaded(true);
      }
    };
    load();
    const i = setInterval(load, POLL_MS);
    return () => clearInterval(i);
  }, [from, to]);

  const trains = [...new Set([...data.alarms, ...data.equipment].map((r) => r.train || '—'))].sort((a, b) =>
    a.localeCompare(b, 'fr', { numeric: true })
  );
  const byTrain = (r) => train === 'all' || (r.train || '—') === train;
  const alarms = data.alarms.filter(byTrain).filter((r) => kind === 'all' || kind === r.category);
  const equipment = kind === 'all' || kind === 'EQUIPMENT' ? data.equipment.filter(byTrain) : [];
  const alarmsOn = alarms.filter((r) => r.alarm_state);

  const control = 'rounded-lg border px-3 py-1.5 text-sm';
  const th = 'pb-2 pr-3 text-[11px] font-semibold uppercase tracking-wide';

  return (
    <DashboardShell title="Événements" subtitle="Comptage passagers · alarmes du train et historique des équipements">
      {(t) => {
        const cs = { borderColor: t.border, background: t.card, color: t.inkPrimary };
        return (
          <>
            {error && (
              <div className="flex items-center gap-2.5 rounded-xl border px-4 py-3 text-xs font-semibold" style={{ borderColor: t.critical, color: t.criticalText, background: t.cardSoft }}>
                <FontAwesomeIcon icon={faTriangleExclamation} />
                {error}
              </div>
            )}
            {data.unreachable.length > 0 && (
              <div className="rounded-xl border px-4 py-2 text-xs" style={{ borderColor: t.border, color: t.warningText, background: t.cardSoft }}>
                Serveurs IA injoignables (leurs événements ne sont pas affichés) : {data.unreachable.join(', ')}
              </div>
            )}

            {/* Filters */}
            <div className="flex flex-wrap items-center gap-3 fade-up">
              <select value={train} onChange={(e) => setTrain(e.target.value)} className={control} style={cs}>
                <option value="all">Tous les trains</option>
                {trains.map((tr) => <option key={tr} value={tr}>Train {tr}</option>)}
              </select>
              <select value={kind} onChange={(e) => setKind(e.target.value)} className={control} style={cs}>
                <option value="all">Tous les types</option>
                <option value="ALARM_HANDLE">Poignée d'alarme</option>
                <option value="CALL_BUTTON">Bouton d'appel</option>
                <option value="EQUIPMENT">Équipements</option>
              </select>
              <label className="text-xs" style={{ color: t.inkMuted }}>
                Du <input type="datetime-local" value={from} onChange={(e) => setFrom(e.target.value)} className={control} style={cs} />
              </label>
              <label className="text-xs" style={{ color: t.inkMuted }}>
                au <input type="datetime-local" value={to} onChange={(e) => setTo(e.target.value)} className={control} style={cs} />
              </label>
              {(from || to) && (
                <button onClick={() => { setFrom(''); setTo(''); }} className="text-xs underline" style={{ color: t.inkSecondary }}>
                  Effacer la période
                </button>
              )}
            </div>

            <div className="grid grid-cols-1 gap-4 fade-up-1 sm:grid-cols-3">
              <StatTile label="Poignées d'alarme (activations)" value={alarmsOn.filter((r) => r.category === 'ALARM_HANDLE').length} icon={faBell} iconColor={t.criticalText} t={t} />
              <StatTile label="Boutons d'appel (activations)" value={alarmsOn.filter((r) => r.category === 'CALL_BUTTON').length} icon={faHandPointer} t={t} />
              <StatTile label="Changements d'équipement" value={equipment.length} icon={faGears} t={t} />
            </div>

            {!loaded ? (
              <p className="text-sm" style={{ color: t.inkMuted }}>Chargement…</p>
            ) : (
              <>
                {kind !== 'EQUIPMENT' && (
                  <ChartCard title="Alarmes du train" subtitle={`${alarms.length} événement(s) · source MQTT MDR-6, envoyées à Milestone`} t={t} className="fade-up-2">
                    {alarms.length === 0 ? (
                      <p className="text-sm" style={{ color: t.inkMuted }}>Aucune alarme sur cette période.</p>
                    ) : (
                      <div className="max-h-[28rem] overflow-auto">
                        <table className="w-full text-sm">
                          <thead>
                            <tr className="text-left" style={{ color: t.inkMuted }}>
                              <th className={th}>Date</th><th className={th}>Train</th><th className={th}>Serveur IA</th>
                              <th className={th}>Type</th><th className={th}>Zone</th><th className={th}>Source</th>
                              <th className={th}>État</th><th className={th}>Milestone</th>
                            </tr>
                          </thead>
                          <tbody>
                            {alarms.map((r) => (
                              <tr key={`${r.jetson_id}-${r.id}`} className="border-t" style={{ borderColor: t.border }}>
                                <td className="py-1.5 pr-3 whitespace-nowrap" style={{ color: t.inkSecondary }}>{fmtDate(r.received_at)}</td>
                                <td className="py-1.5 pr-3" style={{ color: t.inkPrimary }}>{r.train || '—'}</td>
                                <td className="py-1.5 pr-3" style={{ color: t.inkSecondary }}>{r.jetson}</td>
                                <td className="py-1.5 pr-3 font-semibold" style={{ color: t.inkPrimary }}>{CATEGORY_LABEL[r.category] || r.alarm_type || '—'}</td>
                                <td className="py-1.5 pr-3" style={{ color: t.inkSecondary }}>{r.vehicle_zone || '—'}</td>
                                <td className="py-1.5 pr-3" style={{ color: t.inkSecondary }}>{r.alarm_source_id || '—'}</td>
                                <td className="py-1.5 pr-3 font-semibold" style={{ color: r.alarm_state ? t.criticalText : t.goodText }}>
                                  {r.alarm_state ? 'Activée' : 'Relâchée'}
                                </td>
                                <td className="py-1.5 text-xs" style={{ color: String(r.milestone_status || '').startsWith('failed') ? t.criticalText : t.inkMuted }}>
                                  {r.milestone_status || '—'}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </ChartCard>
                )}

                {(kind === 'all' || kind === 'EQUIPMENT') && (
                  <ChartCard title="Historique des équipements" subtitle={`${equipment.length} changement(s) d'état`} t={t} className="fade-up-3">
                    {equipment.length === 0 ? (
                      <p className="text-sm" style={{ color: t.inkMuted }}>Aucun changement sur cette période.</p>
                    ) : (
                      <div className="max-h-[28rem] overflow-auto">
                        <table className="w-full text-sm">
                          <thead>
                            <tr className="text-left" style={{ color: t.inkMuted }}>
                              <th className={th}>Date</th><th className={th}>Train</th><th className={th}>Serveur IA</th>
                              <th className={th}>Équipement</th><th className={th}>État</th>
                            </tr>
                          </thead>
                          <tbody>
                            {equipment.map((r) => (
                              <tr key={`${r.jetson_id}-${r.id}`} className="border-t" style={{ borderColor: t.border }}>
                                <td className="py-1.5 pr-3 whitespace-nowrap" style={{ color: t.inkSecondary }}>{fmtDate(r.received_at)}</td>
                                <td className="py-1.5 pr-3" style={{ color: t.inkPrimary }}>{r.train || '—'}</td>
                                <td className="py-1.5 pr-3" style={{ color: t.inkSecondary }}>{r.jetson}</td>
                                <td className="py-1.5 pr-3 font-semibold" style={{ color: t.inkPrimary }}>{r.equipment}</td>
                                <td className="py-1.5" style={{ color: t.inkSecondary }}>{r.state || '—'}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </ChartCard>
                )}
              </>
            )}
          </>
        );
      }}
    </DashboardShell>
  );
};

export default Evenements;
