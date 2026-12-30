import React, { useState } from 'react';
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome';
import { faTriangleExclamation, faChevronDown, faChevronRight } from '@fortawesome/free-solid-svg-icons';
import DashboardShell from '../../components/dashboard/DashboardShell';
import ChartCard from '../../components/dashboard/ChartCard';
import { useJetsons, trainsOf, trainOf, sumCounts } from './shared';

const Bar = ({ value, max, color, t }) => (
  <div className="flex items-center gap-2">
    <div className="h-2 flex-1 rounded" style={{ background: t.seriesTrack }}>
      <div className="h-2 rounded" style={{ width: `${max ? (value / max) * 100 : 0}%`, background: color }} />
    </div>
    <span className="w-12 text-right text-xs font-semibold" style={{ color: t.inkPrimary }}>{value}</span>
  </div>
);

const Groupes = () => {
  const { jetsons, loaded, error } = useJetsons();
  const [open, setOpen] = useState({});

  const trains = trainsOf(jetsons).map((tr) => {
    const list = jetsons.filter((j) => trainOf(j) === tr);
    return { train: tr, jetsons: list, s: sumCounts(list.flatMap((j) => j.instances)) };
  });
  const maxTotal = Math.max(0, ...trains.map((x) => x.s.total));
  const cars = jetsons.map((j) => ({ j, s: sumCounts(j.instances) }));
  const maxCar = Math.max(0, ...cars.map((x) => x.s.total));

  const th = 'pb-2 pr-3 text-[11px] font-semibold uppercase tracking-wide';

  return (
    <DashboardShell title="Groupes (voitures)" subtitle="Comptage passagers · agrégation par train et par voiture">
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
            <p className="text-sm" style={{ color: t.inkMuted }}>Chargement…</p>
          ) : (
            <>
              <ChartCard
                title="Par train"
                subtitle="Cliquer sur un train pour voir le détail par voiture (serveur IA)"
                t={t}
                className="fade-up"
              >
                <div className="overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead>
                      <tr className="text-left" style={{ color: t.inkMuted }}>
                        <th className={th}>Train</th>
                        <th className={th}>Serveurs IA</th>
                        <th className={th}>Caméras actives</th>
                        <th className={`${th} text-right`}>Montées</th>
                        <th className={`${th} text-right`}>Descentes</th>
                        <th className={`${th} text-right`}>Présents</th>
                        <th className={`${th} w-1/4`}>Total</th>
                      </tr>
                    </thead>
                    <tbody>
                      {trains.map(({ train, jetsons: list, s }) => (
                        <React.Fragment key={train}>
                          <tr
                            className="cursor-pointer border-t"
                            style={{ borderColor: t.border }}
                            onClick={() => setOpen((o) => ({ ...o, [train]: !o[train] }))}
                          >
                            <td className="py-2.5 pr-3 font-semibold" style={{ color: t.inkPrimary }}>
                              <FontAwesomeIcon icon={open[train] ? faChevronDown : faChevronRight} className="mr-2 text-[10px]" style={{ color: t.inkMuted }} />
                              Train {train}
                            </td>
                            <td className="py-2.5 pr-3" style={{ color: t.inkSecondary }}>
                              {list.filter((j) => j.online).length} / {list.length} en ligne
                            </td>
                            <td className="py-2.5 pr-3" style={{ color: t.inkSecondary }}>{s.running} / {s.cameras}</td>
                            <td className="py-2.5 pr-3 text-right" style={{ color: t.inkPrimary }}>{s.in}</td>
                            <td className="py-2.5 pr-3 text-right" style={{ color: t.inkPrimary }}>{s.out}</td>
                            <td className="py-2.5 pr-3 text-right" style={{ color: t.inkPrimary }}>{s.current}</td>
                            <td className="py-2.5"><Bar value={s.total} max={maxTotal} color={t.series} t={t} /></td>
                          </tr>
                          {open[train] && list.map((j) => {
                            const c = sumCounts(j.instances);
                            return (
                              <tr key={j.id} style={{ background: t.cardSoft }}>
                                <td className="py-2 pl-7 pr-3 text-xs" style={{ color: t.inkPrimary }}>
                                  {j.voiture ? `Voiture ${j.voiture}` : j.name}
                                  <span className="ml-2 font-mono" style={{ color: t.inkMuted }}>{j.ip}</span>
                                </td>
                                <td className="py-2 pr-3 text-xs" style={{ color: j.online ? t.goodText : t.criticalText }}>
                                  {j.name} · {j.online ? 'en ligne' : 'injoignable'}
                                </td>
                                <td className="py-2 pr-3 text-xs" style={{ color: t.inkSecondary }}>{c.running} / {c.cameras}</td>
                                <td className="py-2 pr-3 text-right text-xs" style={{ color: t.inkPrimary }}>{c.in}</td>
                                <td className="py-2 pr-3 text-right text-xs" style={{ color: t.inkPrimary }}>{c.out}</td>
                                <td className="py-2 pr-3 text-right text-xs" style={{ color: t.inkPrimary }}>{c.current}</td>
                                <td className="py-2 text-xs" style={{ color: t.inkPrimary }}>{c.total}</td>
                              </tr>
                            );
                          })}
                        </React.Fragment>
                      ))}
                    </tbody>
                  </table>
                </div>
              </ChartCard>

              <ChartCard title="Charge par voiture" subtitle="Total compté par serveur IA (une voiture par serveur)" t={t} className="fade-up-1">
                <div className="flex flex-col gap-2">
                  {cars
                    .slice()
                    .sort((a, b) => b.s.total - a.s.total)
                    .map(({ j, s }) => (
                      <div key={j.id} className="grid grid-cols-[170px_1fr] items-center gap-3 text-xs">
                        <span style={{ color: j.online ? t.inkSecondary : t.inkMuted }}>
                          Train {trainOf(j)} · {j.voiture || j.name}{j.online ? '' : ' (injoignable)'}
                        </span>
                        <Bar value={s.total} max={maxCar} color={t.good} t={t} />
                      </div>
                    ))}
                </div>
              </ChartCard>
            </>
          )}
        </>
      )}
    </DashboardShell>
  );
};

export default Groupes;
