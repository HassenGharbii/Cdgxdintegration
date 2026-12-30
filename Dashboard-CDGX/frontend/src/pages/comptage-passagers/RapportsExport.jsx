import React, { useState } from 'react';
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome';
import { faFileCsv, faPrint, faTriangleExclamation } from '@fortawesome/free-solid-svg-icons';
import DashboardShell from '../../components/dashboard/DashboardShell';
import ChartCard from '../../components/dashboard/ChartCard';
import { COUNTING_API, useJetsons, trainsOf, trainOf, sumCounts, downloadCsv, stamp, fmtDate } from './shared';
import { fetchCountingEvents, CATEGORY_LABEL } from './Evenements';

const RapportsExport = () => {
  const { jetsons, loaded, error } = useJetsons(10000);
  const [train, setTrain] = useState('all');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [busy, setBusy] = useState('');
  const [message, setMessage] = useState(null);

  const trains = trainsOf(jetsons);
  const selected = train === 'all' ? jetsons : jetsons.filter((j) => trainOf(j) === train);
  const suffix = train === 'all' ? 'tous-trains' : `train-${train}`;

  const run = async (name, fn) => {
    setBusy(name);
    setMessage(null);
    try {
      await fn();
    } catch (e) {
      setMessage(`Export impossible : ${e.message || e}`);
    } finally {
      setBusy('');
    }
  };

  const exportCounts = () => {
    const now = new Date().toLocaleString('fr-FR');
    const rows = selected.flatMap((j) =>
      j.instances.length
        ? j.instances.map((i) => [now, trainOf(j), j.name, j.voiture, j.ip, i.name, i.status, i.counting ? 'oui' : 'non',
            i.counts.in_count, i.counts.out_count, i.counts.current, i.counts.total])
        : [[now, trainOf(j), j.name, j.voiture, j.ip, '', j.online ? 'aucune caméra' : 'injoignable', '', '', '', '', '']]
    );
    downloadCsv(`comptage-${suffix}-${stamp()}.csv`,
      ['Horodatage', 'Train', 'Serveur IA', 'Voiture', 'IP', 'Caméra', 'Statut', 'Comptage actif', 'Montées', 'Descentes', 'Présents', 'Total'],
      rows);
  };

  // One request per camera: the crossings tx2 keeps in memory, filtered on the period.
  const exportCrossings = async () => {
    const rows = [];
    const fromT = from ? new Date(from).getTime() : -Infinity;
    const toT = to ? new Date(to).getTime() : Infinity;
    for (const j of selected.filter((x) => x.online)) {
      for (const i of j.instances) {
        const url = `${COUNTING_API}/jetsons/${encodeURIComponent(j.id)}/instances/${encodeURIComponent(i.id)}/events`;
        const json = await (await fetch(url)).json();
        if (!json.success) continue;
        json.data
          .filter((e) => { const ts = new Date(e.timestamp).getTime(); return ts >= fromT && ts <= toT; })
          .forEach((e) => rows.push([fmtDate(e.timestamp), trainOf(j), j.name, j.voiture, i.name, e.direction === 'in' ? 'Montée' : 'Descente', e.track_id]));
      }
    }
    if (!rows.length) throw new Error('aucun passage sur cette sélection');
    downloadCsv(`passages-${suffix}-${stamp()}.csv`, ['Date', 'Train', 'Serveur IA', 'Voiture', 'Caméra', 'Sens', 'Piste'], rows);
  };

  const exportAlarms = async () => {
    const data = await fetchCountingEvents({ from, to, limit: 1000 });
    const keep = (r) => train === 'all' || (r.train || '—') === train;
    const rows = data.alarms.filter(keep).map((r) => [fmtDate(r.received_at), r.train, r.jetson, CATEGORY_LABEL[r.category] || r.alarm_type,
      r.vehicle_zone, r.alarm_source_id, r.alarm_state ? 'Activée' : 'Relâchée', r.milestone_status]);
    if (!rows.length) throw new Error('aucune alarme sur cette sélection');
    downloadCsv(`alarmes-${suffix}-${stamp()}.csv`, ['Date', 'Train', 'Serveur IA', 'Type', 'Zone', 'Source', 'État', 'Milestone'], rows);
  };

  const control = 'rounded-lg border px-3 py-1.5 text-sm';
  const th = 'pb-2 pr-3 text-[11px] font-semibold uppercase tracking-wide';

  return (
    <DashboardShell title="Rapports & export" subtitle="Comptage passagers · export des données">
      {(t) => {
        const cs = { borderColor: t.border, background: t.card, color: t.inkPrimary };
        const Btn = ({ id, icon, label, onClick }) => (
          <button
            onClick={() => run(id, onClick)}
            disabled={!!busy}
            className="inline-flex items-center gap-2 rounded-lg px-3 py-2 text-xs font-semibold disabled:opacity-50"
            style={{ background: t.seriesTrack, color: t.series }}
          >
            <FontAwesomeIcon icon={icon} />
            {busy === id ? 'Export en cours…' : label}
          </button>
        );
        return (
          <>
            {(error || message) && (
              <div className="flex items-center gap-2.5 rounded-xl border px-4 py-3 text-xs font-semibold" style={{ borderColor: t.critical, color: t.criticalText, background: t.cardSoft }}>
                <FontAwesomeIcon icon={faTriangleExclamation} />
                {error || message}
              </div>
            )}

            <ChartCard title="Sélection" subtitle="Le train et la période s'appliquent aux exports ci-dessous" t={t} className="fade-up">
              <div className="flex flex-wrap items-center gap-3">
                <select value={train} onChange={(e) => setTrain(e.target.value)} className={control} style={cs}>
                  <option value="all">Tous les trains</option>
                  {trains.map((tr) => <option key={tr} value={tr}>Train {tr}</option>)}
                </select>
                <label className="text-xs" style={{ color: t.inkMuted }}>
                  Du <input type="datetime-local" value={from} onChange={(e) => setFrom(e.target.value)} className={control} style={cs} />
                </label>
                <label className="text-xs" style={{ color: t.inkMuted }}>
                  au <input type="datetime-local" value={to} onChange={(e) => setTo(e.target.value)} className={control} style={cs} />
                </label>
              </div>
            </ChartCard>

            <ChartCard title="Exports CSV" subtitle="Fichiers lisibles dans Excel (séparateur ;)" t={t} className="fade-up-1">
              <div className="flex flex-col gap-3">
                <div className="flex flex-wrap items-center gap-3">
                  <Btn id="counts" icon={faFileCsv} label="Comptage actuel par caméra" onClick={exportCounts} />
                  <span className="text-xs" style={{ color: t.inkMuted }}>Montées, descentes, présents et total de chaque caméra, maintenant.</span>
                </div>
                <div className="flex flex-wrap items-center gap-3">
                  <Btn id="crossings" icon={faFileCsv} label="Passages (montées / descentes)" onClick={exportCrossings} />
                  <span className="text-xs" style={{ color: t.inkMuted }}>Chaque passage détecté, sur la période ; limité aux derniers passages gardés par chaque serveur IA.</span>
                </div>
                <div className="flex flex-wrap items-center gap-3">
                  <Btn id="alarms" icon={faFileCsv} label="Alarmes du train" onClick={exportAlarms} />
                  <span className="text-xs" style={{ color: t.inkMuted }}>Poignées d'alarme et boutons d'appel, avec l'état de l'envoi à Milestone.</span>
                </div>
              </div>
            </ChartCard>

            <ChartCard
              title="Rapport de fréquentation"
              subtitle={`Situation au ${new Date().toLocaleString('fr-FR')}`}
              t={t}
              className="fade-up-2"
              action={
                <button onClick={() => window.print()} className="inline-flex items-center gap-2 rounded-lg px-3 py-1.5 text-xs font-semibold" style={{ background: t.cardSoft, color: t.inkSecondary }}>
                  <FontAwesomeIcon icon={faPrint} /> Imprimer / PDF
                </button>
              }
            >
              {!loaded ? (
                <p className="text-sm" style={{ color: t.inkMuted }}>Chargement…</p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead>
                      <tr className="text-left" style={{ color: t.inkMuted }}>
                        <th className={th}>Train</th><th className={th}>Serveur IA</th><th className={th}>Voiture</th>
                        <th className={th}>État</th><th className={th}>Caméras</th>
                        <th className={`${th} text-right`}>Montées</th><th className={`${th} text-right`}>Descentes</th>
                        <th className={`${th} text-right`}>Présents</th><th className={`${th} text-right`}>Total</th>
                      </tr>
                    </thead>
                    <tbody>
                      {selected.map((j) => {
                        const s = sumCounts(j.instances);
                        return (
                          <tr key={j.id} className="border-t" style={{ borderColor: t.border }}>
                            <td className="py-2 pr-3 font-semibold" style={{ color: t.inkPrimary }}>{trainOf(j)}</td>
                            <td className="py-2 pr-3" style={{ color: t.inkSecondary }}>{j.name}</td>
                            <td className="py-2 pr-3" style={{ color: t.inkSecondary }}>{j.voiture || '—'}</td>
                            <td className="py-2 pr-3" style={{ color: j.online ? t.goodText : t.criticalText }}>{j.online ? 'En ligne' : 'Injoignable'}</td>
                            <td className="py-2 pr-3" style={{ color: t.inkSecondary }}>{s.running} / {s.cameras}</td>
                            <td className="py-2 pr-3 text-right" style={{ color: t.inkPrimary }}>{s.in}</td>
                            <td className="py-2 pr-3 text-right" style={{ color: t.inkPrimary }}>{s.out}</td>
                            <td className="py-2 pr-3 text-right" style={{ color: t.inkPrimary }}>{s.current}</td>
                            <td className="py-2 text-right font-semibold" style={{ color: t.inkPrimary }}>{s.total}</td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </ChartCard>
          </>
        );
      }}
    </DashboardShell>
  );
};

export default RapportsExport;
