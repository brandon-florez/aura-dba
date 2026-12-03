function round1(n) {
  return Math.round(Number(n) * 10) / 10;
}

/*
  Fórmula propia de AURA DBA.
  Con los valores del caso (CPU 35 %, memoria 75 %, disco 45 %, sin alertas)
  la penalización es solo de memoria: (75 - 60) * 0.16 = 2.4, y el índice queda en 97.6.
*/
function healthScore({ cpu = 0, memPct = 0, diskPct = 0, alertasSeveras = 0, ioStall = 0 }) {
  let penalty = 0;
  const partes = [];
  if (memPct > 60) {
    const p = (memPct - 60) * 0.16;
    penalty += p;
    partes.push(`memoria +${round1(p)}`);
  }
  if (cpu > 80) {
    const p = (cpu - 80) * 0.5;
    penalty += p;
    partes.push(`procesador +${round1(p)}`);
  }
  if (diskPct > 75) {
    const p = (diskPct - 75) * 0.4;
    penalty += p;
    partes.push(`almacenamiento +${round1(p)}`);
  }
  if (alertasSeveras > 0) {
    const p = alertasSeveras * 1.5;
    penalty += p;
    partes.push(`alertas severas +${round1(p)}`);
  }
  if (ioStall > 20) {
    const p = (ioStall - 20) * 0.05;
    penalty += p;
    partes.push(`latencia de E/S +${round1(p)}`);
  }
  const score = Math.max(0, Math.min(100, 100 - penalty));
  return {
    salud: round1(score),
    unhealthy: round1(100 - score),
    penalizacion: round1(penalty),
    partes
  };
}

function semaforoUso(pct) {
  if (pct >= 80) return 'rojo';
  if (pct >= 60) return 'amarillo';
  return 'verde';
}

function proyectarDisco(puntos) {
  if (!puntos || puntos.length < 2) {
    return { muestras: puntos ? puntos.length : 0, pendienteGbDia: 0, diasParaLlenar: null, suficiente: false, motivo: 'muestras' };
  }
  const t0 = puntos[0].t;
  const xs = puntos.map((p) => (p.t - t0) / 86400000);
  const ys = puntos.map((p) => p.v);
  const mean = (arr) => arr.reduce((a, b) => a + b, 0) / arr.length;
  const mx = mean(xs);
  const my = mean(ys);
  let num = 0;
  let den = 0;
  for (let i = 0; i < xs.length; i += 1) {
    num += (xs[i] - mx) * (ys[i] - my);
    den += (xs[i] - mx) ** 2;
  }
  const slope = den === 0 ? 0 : num / den;
  const spanDias = xs[xs.length - 1];
  if (spanDias < (15 / 1440)) {
    return {
      muestras: puntos.length,
      pendienteGbDia: 0,
      suficiente: false,
      motivo: 'tiempo'
    };
  }
  return {
    muestras: puntos.length,
    pendienteGbDia: Math.round(slope * 1000) / 1000,
    suficiente: true
  };
}

module.exports = { healthScore, semaforoUso, proyectarDisco, round1 };
