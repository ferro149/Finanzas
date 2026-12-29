'use strict';
let D = null, TAB = 'resumen';
const SECCIONES = ['Ingreso', 'Servicios e impuestos', 'Consumibles', 'Jubilación', 'Pago desde ahorros'];
const GASTOS_SEC = ['Servicios e impuestos', 'Consumibles'];
const esGasto = i => GASTOS_SEC.indexOf(i['Sección']) >= 0;
const fA = new Intl.NumberFormat('es-AR', { style:'currency', currency:'ARS', maximumFractionDigits:0 });
const fU = new Intl.NumberFormat('es-AR', { style:'currency', currency:'USD', minimumFractionDigits:2 });
const fE = new Intl.NumberFormat('es-AR', { style:'currency', currency:'EUR', minimumFractionDigits:2 });
const fP = new Intl.NumberFormat('es-AR', { maximumFractionDigits:1 });
const fN = new Intl.NumberFormat('es-AR', { minimumFractionDigits:2, maximumFractionDigits:2 });
/* Ojito: oculta todos los importes, en pesos, dólares y euros (queda guardado en este dispositivo). */
let OCULTO = false; try { OCULTO = localStorage.getItem('finanzas_oculto') === '1'; } catch (e) {}
const fmtN = v => OCULTO ? '••••' : fN.format(Number(v) || 0);
const fmt = (v, mon) => OCULTO ? (mon === 'USD' ? 'US$' : mon === 'EUR' ? '€' : '$') + ' ••••' : (mon === 'USD' ? fU : mon === 'EUR' ? fE : fA).format(Number(v) || 0);
const num = v => (v === '' || v === null || v === undefined) ? null : Number(v);
const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const signo = v => (v > 0 && !OCULTO ? '+' : '');
const signoU = signo;

document.querySelectorAll('nav button').forEach(b => b.onclick = () => {
  document.querySelectorAll('nav button').forEach(x => x.classList.remove('on'));
  b.classList.add('on'); TAB = b.dataset.t; render(); window.scrollTo(0, 0);
});

/* Cambiar de pestaña: deslizando el dedo (celular) o con las flechas ← → (compu). */
function irTab(delta) {
  const bs = Array.from(document.querySelectorAll('nav button'));
  const i = bs.findIndex(b => b.dataset.t === TAB);
  const j = i + delta;
  if (j < 0 || j >= bs.length) return;
  bs[j].click();
  bs[j].scrollIntoView({ inline: 'nearest', block: 'nearest' });
}
let TOQUE = null;
document.addEventListener('touchstart', e => {
  if (e.touches.length !== 1 || document.getElementById('modal').classList.contains('on')) { TOQUE = null; return; }
  const t = e.target;
  // No cambiar de pestaña si el dedo empezó sobre algo que se desplaza de costado o un campo.
  let el = t, scroll = false;
  while (el && el !== document.body) {
    if (el.scrollWidth > el.clientWidth + 2 && getComputedStyle(el).overflowX !== 'visible') { scroll = true; break; }
    el = el.parentElement;
  }
  if (scroll || /INPUT|SELECT|TEXTAREA/.test(t.tagName)) { TOQUE = null; return; }
  TOQUE = { x: e.touches[0].clientX, y: e.touches[0].clientY, t: Date.now() };
}, { passive: true });
document.addEventListener('touchend', e => {
  if (!TOQUE) return;
  const dx = e.changedTouches[0].clientX - TOQUE.x, dy = e.changedTouches[0].clientY - TOQUE.y;
  const rapido = Date.now() - TOQUE.t < 700;
  TOQUE = null;
  if (rapido && Math.abs(dx) > 70 && Math.abs(dx) > Math.abs(dy) * 1.8) irTab(dx < 0 ? 1 : -1);
}, { passive: true });
document.addEventListener('keydown', e => {
  if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
  if (/INPUT|SELECT|TEXTAREA/.test(document.activeElement.tagName) || document.getElementById('modal').classList.contains('on')) return;
  irTab(e.key === 'ArrowRight' ? 1 : -1);
});

function toast(m) { const t = document.getElementById('toast'); t.textContent = m; t.hidden = false; clearTimeout(t._t); t._t = setTimeout(() => { t.hidden = true; }, 3500); }
function err(e) { toast('Error: ' + (e && e.message ? e.message : e)); }
/* ---------- Conexión, datos guardados en el dispositivo y cola de cambios ----------
   Igual que la cartera: todo se muestra y se cambia al instante en este dispositivo.
   Cada cambio entra en una cola que se manda al servidor (Apps Script) en orden; si no hay señal,
   queda guardada y se manda cuando vuelve. Mientras haya cambios pendientes no se pisa nada con datos viejos. */
const LS_CFG = 'finanzas_cfg', LS_DATA = 'finanzas_data', LS_Q = 'finanzas_cola';
function lsGet(k, d) { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : d; } catch (e) { return d; } }
function lsSet(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} }
function uid() { return 'x' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6); }

let cfg = lsGet(LS_CFG, null);
let cola = lsGet(LS_Q, []);
let CACHE = {};          // meses ya vistos (también queda guardado en el dispositivo)
let PEDIDO = 0, CAMBIOS = 0, MES_VISTA = '', RENDER_PEND = false;
let ultSync = null, estadoClave = false, enLinea = true, bombeando = false, leyendo = 0;
const GLOBALES = ['cuentas', 'metas', 'movimientos', 'ahorros', 'medios', 'eurusd', 'meses', 'usuario'];

function setEstado() {
  const el = document.getElementById('estado'); if (!el) return;
  let txt, mal = false;
  if (!cfg) { txt = 'Falta configurar la conexión (Ajustes)'; mal = true; }
  else if (estadoClave) { txt = 'Clave incorrecta: revisá Ajustes'; mal = true; }
  else if (!enLinea) { txt = 'Sin conexión' + (cola.length ? ' · ' + cola.length + ' cambio' + (cola.length > 1 ? 's' : '') + ' sin enviar' : ' · datos guardados en este dispositivo'); mal = !!cola.length; }
  else if (cola.length) txt = 'Enviando ' + cola.length + ' cambio' + (cola.length > 1 ? 's' : '') + '…';
  else if (leyendo) txt = 'Actualizando…';
  else if (ultSync) txt = 'Sincronizado ' + ultSync.toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit', hour12: false });
  else txt = 'Datos guardados en este dispositivo';
  el.textContent = txt; el.className = 'estado' + (mal ? ' mal' : '');
}

function conTiempo(url, opts) {
  const ac = new AbortController(), h = setTimeout(() => ac.abort(), 30000);
  opts = opts || {}; opts.signal = ac.signal;
  return fetch(url, opts).then(r => { clearTimeout(h); return r.json(); }, e => { clearTimeout(h); throw e; });
}
function post(fn, args) {
  const cuerpo = { clave: cfg.clave, usuario: cfg.usuario || '', accion: 'llamar', fn: fn, args: args };
  return conTiempo(cfg.url, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify(cuerpo) });
}

function guardarCache() {
  if (!D) return;
  CACHE[D.mes] = D;
  const meses = Object.keys(CACHE).sort().slice(-6), guardar = {};
  meses.forEach(m => guardar[m] = CACHE[m]);
  lsSet(LS_DATA, { mes: D.mes, meses: guardar });
}
/** No redibujar mientras escribís en un campo, hay una ventana abierta o tenés el dedo apoyado en un botón: se hace después.
   Lo del dedo importa: al tocar "Guardar gasto" el campo pierde el foco antes del clic; si en ese momento se redibujaba,
   el botón se reemplazaba bajo el dedo, el clic se perdía y los campos quedaban vacíos sin guardar nada. */
let PULSANDO = false, tPulsa = 0;
function ocupado() { return PULSANDO || document.getElementById('modal').classList.contains('on') || /INPUT|SELECT|TEXTAREA/.test((document.activeElement || {}).tagName || ''); }
function pintar() { if (ocupado()) { RENDER_PEND = true; return; } RENDER_PEND = false; render(); }
function pintarPendiente() { if (RENDER_PEND && !ocupado()) pintar(); }
document.addEventListener('focusout', () => setTimeout(pintarPendiente, 0));
document.addEventListener('pointerdown', () => { PULSANDO = true; clearTimeout(tPulsa); }, true);
['pointerup', 'pointercancel'].forEach(ev => document.addEventListener(ev, () => {
  clearTimeout(tPulsa); tPulsa = setTimeout(() => { PULSANDO = false; pintarPendiente(); }, 400);   // deja pasar el clic primero
}, true));

function opcionesMes(d) { document.getElementById('selMes').innerHTML = d.meses.map(m => `<option ${m === d.mes ? 'selected' : ''}>${m}</option>`).join(''); }
function mostrar(d) {
  D = d; MES_VISTA = d.mes;
  document.getElementById('carga').style.display = 'none';
  opcionesMes(d); guardarCache(); render(); setEstado();
}
/** Cambia de mes: si ya está en el dispositivo se ve al instante; igual se actualiza desde el servidor. */
function cargar(mes) {
  mes = mes || '';
  MES_VISTA = mes;
  if (mes && CACHE[mes] && D) {
    const c = CACHE[mes];
    GLOBALES.forEach(k => c[k] = D[k]);   // cuentas, metas, etc. son las mismas para todos los meses
    mostrar(c);
  } else if (!D) document.getElementById('carga').style.display = 'block';
  if (cola.length) pump(); else leer();
}

/** Trae del servidor el mes que estás mirando. No corre si hay cambios sin enviar. */
function leer() {
  if (!cfg || estadoClave || cola.length) return Promise.resolve();
  const id = ++PEDIDO, mes = MES_VISTA, cambios = CAMBIOS;
  leyendo++; setEstado();
  return conTiempo(cfg.url + '?accion=leer&clave=' + encodeURIComponent(cfg.clave) + '&mes=' + encodeURIComponent(mes)).then(r => {
    enLinea = true;
    if (!r || !r.ok) {
      if (r && /Clave/.test(r.error || '')) estadoClave = true;
      const msg = 'Error del servidor: ' + ((r && r.error) || 'desconocido');
      if (!D) document.getElementById('carga').textContent = msg; else toast(msg);
      return;
    }
    delete r.ok;
    ultSync = new Date();
    if (cola.length || cambios !== CAMBIOS) return; // hubo cambios mientras leía: estos datos ya son viejos y se vuelve a leer
    if (id !== PEDIDO) { CACHE[r.mes] = r; return; } // ya pediste otro mes
    if (D && JSON.stringify(D) === JSON.stringify(r)) return;   // nada cambió: no redibujar
    const habia = !!D;
    D = r; MES_VISTA = r.mes;
    document.getElementById('carga').style.display = 'none';
    opcionesMes(r); guardarCache();
    habia ? pintar() : render();
  }).catch(() => {
    enLinea = false;
    if (!D) document.getElementById('carga').textContent = 'Sin conexión y sin datos guardados en este dispositivo.';
  }).then(() => { leyendo--; setEstado(); });
}

/** Manda la cola en orden. Si el servidor rechaza un cambio avisa, lo saca y al final vuelve a leer. */
function pump() {
  if (bombeando || !cfg || estadoClave) return Promise.resolve();
  bombeando = true; setEstado();
  const paso = () => {
    if (!cola.length) return Promise.resolve();
    const op = cola[0];
    return post(op.fn, op.args).then(r => {
      enLinea = true;
      if (r && r.ok) { cola.shift(); lsSet(LS_Q, cola); setEstado(); return paso(); }
      if (r && /Clave/.test(r.error || '')) { estadoClave = true; return; }
      toast('El servidor rechazó un cambio: ' + ((r && r.error) || 'error'));
      cola.shift(); lsSet(LS_Q, cola); return paso();
    });
  };
  return paso().catch(() => { enLinea = false; }).then(() => {
    bombeando = false; setEstado();
    if (!cola.length && !estadoClave && enLinea) return leer();
  });
}
/** Guarda un cambio: ya se aplicó en pantalla; acá entra en la cola y se manda. */
function enviar(fn, args) {
  CAMBIOS++;
  cola.push({ fn: fn, args: args }); lsSet(LS_Q, cola);
  guardarCache(); setEstado(); pump();
}
function refrescar() { if (cola.length) pump(); else leer(); }

/* ---------- Ajustes (dirección del servidor, clave y tu nombre) ---------- */
function modalAjustes() {
  abrir(`<h2>${cfg ? 'Ajustes' : 'Conexión'}</h2>
    <label>Dirección del servidor (termina en /exec)</label><input id="aU" autocapitalize="off" autocorrect="off" spellcheck="false" value="${esc(cfg ? cfg.url : '')}">
    <label>Clave</label><input id="aK" type="password" autocomplete="off" value="${esc(cfg ? cfg.clave : '')}">
    <label>Tu nombre (queda anotado en los gastos que cargues)</label><input id="aN" placeholder="Ej: Leo" value="${esc(cfg ? cfg.usuario || '' : '')}">
    <div class="mut" style="margin-top:8px">Se guardan solo en este dispositivo.</div>
    ${cfg ? '<div class="acc" style="justify-content:flex-start"><button class="btn sec2" onclick="olvidar()">Olvidar conexión y datos de este dispositivo</button></div>' : ''}
    <div class="acc">${cfg ? '<button class="btn sec2" onclick="cerrar()">Cancelar</button>' : ''}<button class="btn" onclick="guardarAjustes()">Guardar</button></div>`);
}
function guardarAjustes() {
  const u = val('aU').trim(), k = val('aK'), n = val('aN').trim();
  if (!/^https:\/\/script\.google\.com\/.+\/exec$/.test(u)) return toast('La dirección tiene que empezar con https://script.google.com/ y terminar en /exec');
  if (!k) return toast('Falta la clave');
  const cambio = !cfg || cfg.url !== u || cfg.clave !== k;
  cfg = { url: u, clave: k, usuario: n }; lsSet(LS_CFG, cfg); estadoClave = false;
  cerrar(); setEstado();
  if (cambio) refrescar();
}
function olvidar() {
  if (cola.length) return confirmar('Olvidar este dispositivo', 'Hay ' + cola.length + ' cambios sin enviar que se van a perder.', borrarDispositivo, 'Olvidar', true);
  borrarDispositivo();
}
function borrarDispositivo() {
  try { [LS_CFG, LS_DATA, LS_Q, 'finOrden'].forEach(k => localStorage.removeItem(k)); } catch (e) {}
  location.reload();
}

/* ---------- Cálculos ---------- */
function cot() { return Number(D.mesInfo.usd) || 0; }
function aARS(v, mon) { v = Number(v) || 0; return mon === 'USD' ? v * cot() : v; }
function aUSD(v, mon) { v = Number(v) || 0; return mon === 'USD' ? v : (cot() ? v / cot() : 0); }
const esLeo = i => i['Sección'] === 'Ingreso' && String(i['Ítem']).trim().toUpperCase() === 'LEO';
const sec = s => D.items.filter(i => i['Sección'] === s);

function calc() {
  const presUSD = Number(D.mesInfo.pres) || 0;
  const ingresoARS = presUSD * cot();
  const otrosUSD = sec('Ingreso').filter(i => !esLeo(i)).reduce((a, i) => a + aUSD(i.Presupuestado, i.Moneda), 0);
  const leoUSD = presUSD - otrosUSD;
  const gastos = D.items.filter(esGasto).reduce((a, i) => a + aARS(i.Presupuestado, i.Moneda), 0);
  const gastosReal = D.items.filter(esGasto).reduce((a, i) => a + aARS(num(i['Pagado real']) ?? (i.Listo === true ? i.Presupuestado : 0), i.Moneda), 0);
  const jubil = sec('Jubilación').reduce((a, i) => a + aARS(i.Presupuestado, i.Moneda), 0);
  const ahorro = ingresoARS - gastos - jubil;
  const ahorroUSD = cot() ? ahorro / cot() : 0;
  const metas = D.metas.map(m => {
    const pct = Number(m['% del ahorro']) || 0;
    const asignado = ahorroUSD * pct;
    const pagos = sec('Pago desde ahorros').filter(i => i.Meta === m.Meta).reduce((a, i) => a + aUSD(i.Presupuestado, i.Moneda), 0);
    return { meta: m.Meta, cuenta: m.Cuenta, pct, asignado, pagos, neto: asignado - pagos };
  });
  const pctTotal = metas.reduce((a, m) => a + m.pct, 0);
  const pagosUSD = D.items.filter(i => i['Sección'] !== 'Ingreso' && i.Moneda === 'USD').reduce((a, i) => a + (Number(i.Presupuestado) || 0), 0);
  const ahorroNeto = metas.reduce((a, m) => a + m.neto, 0);
  const vender = presUSD - otrosUSD - pagosUSD - ahorroNeto;
  const pagables = D.items.filter(i => i['Sección'] !== 'Ingreso');
  return { presUSD, ingresoARS, otrosUSD, leoUSD, gastos, gastosReal, jubil, ahorro, ahorroUSD, metas, pctTotal, pagosUSD, ahorroNeto, vender,
    listos: pagables.filter(i => i.Listo === true).length, total: pagables.length };
}

/** Saldos de metas para el mes elegido: anterior (cierre del mes previo), a ahorrar y nuevo. */
function saldosMetas() {
  const c = calc(), M = D.mes;
  return D.metas.map(m => {
    let anterior = Number(m['Saldo inicial USD']) || 0, manualMes = 0, confirmado = null;
    D.ahorros.filter(a => a.Meta === m.Meta).forEach(a => {
      const v = Number(a['Importe USD']) || 0;
      const esAporte = String(a.ID).indexOf('A-') === 0;
      const mesMov = esAporte ? String(a.ID).slice(2, 9) : String(a.Fecha).slice(0, 7);
      if (mesMov < M) anterior += v;
      else if (mesMov === M) { if (esAporte) confirmado = v; else manualMes += v; }
    });
    const cm = c.metas.find(x => x.meta === m.Meta) || { neto: 0 };
    const aAhorrar = cm.neto;
    const nuevo = anterior + (confirmado === null ? aAhorrar : confirmado) + manualMes;
    return { meta: m.Meta, cuenta: m.Cuenta, anterior, aAhorrar, confirmado, manualMes, nuevo };
  });
}
function estadoAporte(sm) {
  const conf = sm.filter(s => s.confirmado !== null);
  if (!conf.length) return 'pendiente';
  const igual = sm.every(s => s.confirmado !== null && Math.abs(s.confirmado - Math.round(s.aAhorrar * 100) / 100) < 0.01);
  return igual ? 'ok' : 'cambio';
}
function saldosCuentas() {
  return D.cuentas.map(c => {
    const movs = D.movimientos.filter(m => m.Cuenta === c.Cuenta).reduce((a, m) => a + (Number(m.Importe) || 0), 0);
    const ini = num(c['Saldo inicial']);
    const saldo = ini === null && !movs ? null : (ini || 0) + movs;
    let usd = null;
    if (saldo !== null) usd = c.Moneda === 'EUR' ? saldo * (Number(D.eurusd) || 0) : c.Moneda === 'ARS' ? (cot() ? saldo / cot() : 0) : saldo;
    return { ...c, saldo, usd };
  });
}

/* ---------- Vistas ---------- */
function render() {
  if (!D) return;
  document.getElementById('vista').innerHTML = ({ resumen: vResumen, gastos: vGastos, presupuesto: vPresupuesto, transferencias: vTransfer, cuentas: vCuentas, ahorros: vAhorros })[TAB]();
}

function vResumen() {
  const c = calc();
  const pct = c.total ? Math.round(c.listos / c.total * 100) : 0;
  const hoy = new Date(), mesHoy = hoy.getFullYear() + '-' + String(hoy.getMonth() + 1).padStart(2, '0');
  const prox = D.items.filter(i => i.Listo !== true && num(i['Vence (día)']) && i['Sección'] !== 'Ingreso')
    .filter(i => D.mes !== mesHoy || Number(i['Vence (día)']) >= hoy.getDate() - 3)
    .sort((a, b) => a['Vence (día)'] - b['Vence (día)']).slice(0, 8);
  const metas = c.metas.filter(m => m.pct > 0 || m.pagos);
  return `
  <div class="kpis">
    <div class="kpi"><div class="l">Ingreso del mes</div><div class="v">${fmt(c.presUSD, 'USD')}</div><div class="s">${fmt(c.ingresoARS)}</div></div>
    <div class="kpi"><div class="l">Gastos presupuestados</div><div class="v">${fmt(c.gastos)}</div><div class="s">Pagado: ${fmt(c.gastosReal)}</div></div>
    <div class="kpi"><div class="l">US$ a vender</div><div class="v">${fmt(c.vender, 'USD')}</div><div class="s">${fmt(c.vender * cot())}</div></div>
    <div class="kpi"><div class="l">Ahorro total</div><div class="v ${c.ahorro < 0 ? 'neg' : 'pos'}">${fmt(c.ahorroUSD, 'USD')}</div><div class="s">${c.ingresoARS ? fP.format(c.ahorro / c.ingresoARS * 100) : 0}% del ingreso</div></div>
  </div>
  <div class="card"><h2>Pagos del mes <span class="mut">${c.listos} de ${c.total}</span></h2><div class="bar"><i style="width:${pct}%"></i></div></div>
  <div class="card"><h2>Reparto del ahorro (US$)</h2><table>
    <tr><th>Meta</th><th class="n">Asignado</th><th class="n">Pagos</th><th class="n">A ahorrar</th></tr>
    ${metas.map(m => `<tr><td>${esc(m.meta)} <span class="mut">${fP.format(m.pct * 100)}%</span></td>
      <td class="n">${fmtN(m.asignado)}</td><td class="n">${m.pagos ? '−' + fmtN(m.pagos) : '—'}</td>
      <td class="n"><b class="${m.neto < 0 ? 'neg' : ''}">${fmtN(m.neto)}</b></td></tr>`).join('')}
  </table></div>
  <div class="card"><h2>Próximos vencimientos</h2>${prox.length ? `<table>${prox.map(i => `<tr><td style="width:62px"><b>Día ${i['Vence (día)']}</b></td><td>${esc(i['Ítem'])}<div class="mut">${esc(i['Medio de pago'] || '—')}</div></td><td class="n">${fmt(i.Presupuestado, i.Moneda)}</td></tr>`).join('')}</table>` : '<div class="mut">Nada pendiente con fecha.</div>'}</div>
  <div class="acc"><button class="btn" onclick="modalMesNuevo()">➕ Crear mes siguiente</button></div>`;
}

function tarjetaItem(i) {
  const s = i['Sección'];
  const real = num(i['Pagado real']), ant = num(i['Mes anterior']);
  const pres = Number(i.Presupuestado) || 0;
  const difTxt = (d, base) => `${signo(d)}${fmt(d, i.Moneda)}${base ? ' (' + signo(d) + fP.format(d / base * 100) + '%)' : ''}`;
  const dAnt = ant !== null ? ant - pres : null;
  const dif = real !== null ? real - pres : null;
  const cat = catDeItem(i);
  const cuota = Number(i['Total cuotas']) ? `<span class="chip">Cuota ${Number(i.Cuota) || 1} de ${Number(i['Total cuotas'])}</span>` : '';
  return `<div class="item ${i.Listo === true ? 'listo' : ''}">
    <div class="top">
      <input type="checkbox" class="chk" ${i.Listo === true ? 'checked' : ''} onchange="marcar('${i.ID}', this.checked)">
      <div class="nom" onclick="modalItem('${i.ID}')">${esc(i['Ítem'])}${cuota}
        <div class="meta">${esc(i['Medio de pago'] || 'Sin medio de pago')}${i['Vence (día)'] ? ' · vence día ' + i['Vence (día)'] : ''}${i.Comentario ? ' · ' + esc(i.Comentario) : ''}${i.Meta ? ' · sale de ' + esc(i.Meta) : ''}</div></div>
    </div>
    <div class="nums">
      <div><span>Presupuesto</span>${fmt(i.Presupuestado, i.Moneda)}</div>
      <div><span>Mes anterior</span>${ant === null ? '—' : fmt(ant, i.Moneda)}${dAnt ? `<div class="dif mut" title="Mes anterior vs. presupuesto de este mes">${difTxt(dAnt, pres)}</div>` : ''}</div>
      <div><span>Pagado${cat ? ' (desde Gastos)' : ''}</span>${cat ? `<div style="padding:7px 0;font-weight:600">${real === null ? '—' : fmt(real, i.Moneda)}</div>` : `<input class="real" type="number" step="0.01" inputmode="decimal" value="${real === null ? '' : real}" placeholder="${i.Moneda}" onchange="guardarReal('${i.ID}', this.value)">`}
        ${dif ? `<div class="dif ${dif > 0 ? 'neg' : 'pos'}" title="Pagado vs. presupuesto">${difTxt(dif, pres)}</div>` : ''}</div>
    </div></div>`;
}

const normTxt = s => String(s || '').trim().toUpperCase();
function catDeItem(i) { return i['En gastos'] === true; }
function categorias() { return D.items.filter(i => i['En gastos'] === true); }
const hoyISO = () => { const d = new Date(); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); };
let ULT_CAT = '', ULT_FEC = '';
/** Lo que vas escribiendo en "Cargar gasto": si la pantalla se redibuja (llegan datos nuevos), no se pierde. */
let BORR = { imp: '', des: '' };

function vGastos() {
  const cats = categorias();
  if (!cats.length) return '<div class="card"><h2>Gastos</h2><div class="mut">No hay ítems marcados como "Aparece en Gastos". Editá un ítem del presupuesto y tildalo.</div></div>';
  const sel = cats.some(c => normTxt(c['Ítem']) === ULT_CAT) ? ULT_CAT : normTxt(cats[0]['Ítem']);
  const resumen = cats.map(c => {
    const pres = Number(c.Presupuestado) || 0;
    const gast = D.gastos.filter(g => normTxt(g['Categoría']) === normTxt(c['Ítem'])).reduce((a, g) => a + (Number(g.Importe) || 0), 0);
    return { nombre: c['Ítem'], pres, gast, resta: pres - gast, pct: pres ? gast / pres * 100 : (gast ? 100 : 0) };
  });
  const tP = resumen.reduce((a, r) => a + r.pres, 0), tG = resumen.reduce((a, r) => a + r.gast, 0);
  const lista = listaGastos();
  const hayFiltro = FGAS.cat || FGAS.texto;
  const totLista = lista.reduce((a, g) => a + (Number(g.Importe) || 0), 0);
  const selG = (k, opciones, todos) => `<select class="inp" onchange="filtroGas('${k}', this.value)">${todos === null ? '' : `<option value="">${todos}</option>`}${opciones.map(o => `<option value="${esc(o[0])}" ${o[0] === FGAS[k] ? 'selected' : ''}>${esc(o[1])}</option>`).join('')}</select>`;
  const fec = ULT_FEC || (D.mes === hoyISO().slice(0, 7) ? hoyISO() : D.mes + '-01');
  const nombreCat = k => (cats.find(c => normTxt(c['Ítem']) === normTxt(k)) || {})['Ítem'] || k;
  return `<div class="card"><h2>Cargar gasto</h2>
    <label class="mut">Categoría</label><select class="inp" id="gCat" onchange="ULT_CAT=this.value">${cats.map(c => `<option value="${esc(normTxt(c['Ítem']))}" ${normTxt(c['Ítem']) === sel ? 'selected' : ''}>${esc(c['Ítem'])}</option>`).join('')}</select>
    <div class="fila" style="margin-top:8px">
      <div class="campo"><label>Importe ($)</label><input class="inp" id="gImp" type="number" step="0.01" inputmode="decimal" placeholder="0" value="${esc(BORR.imp)}" oninput="BORR.imp=this.value"></div>
      <div class="campo"><label>Fecha</label><input class="inp" id="gFec" type="date" value="${fec}" onchange="ULT_FEC=this.value"></div>
    </div>
    <div class="campo" style="margin-top:8px"><label>Descripción (opcional)</label><input class="inp" id="gDes" placeholder="Ej: compra semanal" value="${esc(BORR.des)}" oninput="BORR.des=this.value"></div>
    <div class="acc"><button class="btn" onclick="guardarGasto()">Guardar gasto</button></div></div>
  <div class="card"><h2>Gastado vs. presupuestado <span class="mut">${D.mes}</span></h2>
    ${resumen.map(r => `<div class="cat"><div class="t"><span>${esc(r.nombre)}</span><span>${fmt(r.gast)} <span class="mut">/ ${fmt(r.pres)}</span></span></div>
      <div class="bar ${r.resta < 0 ? 'over' : ''}"><i style="width:${Math.min(r.pct, 100)}%"></i></div>
      <div class="mut" style="margin-top:3px">${r.resta < 0 ? `<b class="neg">Te pasaste ${fmt(-r.resta)} (${fP.format(r.pct - 100)}% más)</b>` : `Quedan ${fmt(r.resta)} · ${fP.format(r.pct)}% usado`}</div></div>`).join('')}
    <div class="cat"><div class="t"><span>Total</span><span>${fmt(tG)} <span class="mut">/ ${fmt(tP)}</span></span></div>
      <div class="mut" style="margin-top:3px">${tP - tG < 0 ? `<b class="neg">Te pasaste ${fmt(tG - tP)}</b>` : `Quedan ${fmt(tP - tG)}`}</div></div>
  </div>
  <div class="card"><h2>Gastos del mes <span class="mut">${hayFiltro ? lista.length + ' de ' + D.gastos.length : lista.length}</span></h2>
    ${D.gastos.length ? `<div class="filtros">
      ${selG('cat', cats.map(c => [normTxt(c['Ítem']), c['Ítem']]), 'Todas las categorías')}
      <input class="inp" type="search" placeholder="Buscar en descripción" value="${esc(FGAS.texto)}" onchange="filtroGas('texto', this.value)">
      ${selG('orden', [['fecha-desc', 'Más nuevos primero'], ['fecha-asc', 'Más viejos primero'], ['imp-desc', 'Mayor importe primero'], ['imp-asc', 'Menor importe primero'], ['cat', 'Por categoría']], null)}
      ${hayFiltro ? `<button class="btn sec2 sm" onclick="Object.assign(FGAS,{cat:'',texto:''});render()">Limpiar</button>` : ''}
    </div>` : ''}<table>
    ${lista.map(g => `<tr><td style="width:50px" class="mut">${esc(String(g.Fecha).slice(8, 10) + '/' + String(g.Fecha).slice(5, 7))}</td>
      <td>${esc(nombreCat(g['Categoría']))}<div class="mut">${esc(g['Descripción'])}</div></td>
      <td class="n"><b>${fmt(g.Importe)}</b></td>
      <td class="n" style="width:84px"><button class="lnk" onclick="modalGasto('${g.ID}')">Editar</button><button class="lnk" onclick="borrarGasto('${g.ID}')">Borrar</button></td></tr>`).join('') || `<tr><td class="mut">${D.gastos.length ? 'No hay gastos con estos filtros.' : 'Todavía no cargaste gastos este mes.'}</td></tr>`}
    ${hayFiltro && lista.length ? `<tr class="tot"><td colspan="2">${lista.length} gasto${lista.length === 1 ? '' : 's'}</td><td class="n">${fmt(totLista)}</td><td></td></tr>` : ''}
  </table></div>`;
}

/* Lista de gastos del mes: filtro por categoría y texto, y orden elegido */
const FGAS = { cat: '', texto: '', orden: 'fecha-desc' };
function filtroGas(k, v) { FGAS[k] = v; render(); }
function listaGastos() {
  const t = normTxt(FGAS.texto.trim());
  const porFecha = (a, b) => String(a.Fecha).localeCompare(String(b.Fecha)) || String(a._t || '').localeCompare(String(b._t || ''));
  const cmp = {
    'fecha-desc': (a, b) => porFecha(b, a),
    'fecha-asc': porFecha,
    'imp-desc': (a, b) => (Number(b.Importe) || 0) - (Number(a.Importe) || 0) || porFecha(b, a),
    'imp-asc': (a, b) => (Number(a.Importe) || 0) - (Number(b.Importe) || 0) || porFecha(b, a),
    'cat': (a, b) => normTxt(a['Categoría']).localeCompare(normTxt(b['Categoría'])) || porFecha(b, a)
  }[FGAS.orden] || ((a, b) => porFecha(b, a));
  return D.gastos.filter(g => (!FGAS.cat || normTxt(g['Categoría']) === FGAS.cat) &&
    (!t || normTxt(g['Descripción']).indexOf(t) >= 0 || normTxt(g['Categoría']).indexOf(t) >= 0)).sort(cmp);
}

/** Aplica localmente la regla del servidor: Pagado = suma de gastos; tilde al llegar al presupuesto. */
function resincronizarLocal(cat) {
  const it = D.items.find(i => i['En gastos'] === true && normTxt(i['Ítem']) === normTxt(cat));
  if (!it) return;
  const suma = D.gastos.filter(g => normTxt(g['Categoría']) === normTxt(cat)).reduce((a, g) => a + (Number(g.Importe) || 0), 0);
  it['Pagado real'] = suma ? Math.round(suma * 100) / 100 : '';
  it.Listo = suma > 0 && suma >= (Number(it.Presupuestado) || 0);
}

function guardarGasto(id) {
  const pre = id ? 'm' : 'g';
  const g = { id: id || uid(), categoria: val(pre + 'Cat'), importe: val(pre + 'Imp'), fecha: val(pre + 'Fec') || hoyISO(), descripcion: val(pre + 'Des').trim() };
  if (!id) g.nuevo = true;
  if (!(Number(g.importe) > 0)) return toast('Poné un importe');
  if (id) cerrar(); else BORR = { imp: '', des: '' };
  ULT_CAT = id ? ULT_CAT : g.categoria; if (!id) ULT_FEC = g.fecha;
  const enMes = g.fecha.slice(0, 7) === D.mes;
  if (id) {
    const local = D.gastos.find(x => x.ID === id);
    const catAnt = local['Categoría'];
    Object.assign(local, { 'Categoría': g.categoria, Importe: Number(g.importe), Fecha: g.fecha, 'Descripción': g.descripcion });
    if (!enMes) D.gastos = D.gastos.filter(x => x.ID !== id);
    resincronizarLocal(catAnt);
  } else if (enMes) {
    D.gastos.push({ ID: g.id, 'Categoría': g.categoria, Importe: Number(g.importe), Fecha: g.fecha, 'Descripción': g.descripcion, _t: new Date().toISOString() });
  }
  resincronizarLocal(g.categoria);
  render();
  if (!id) { const f = document.getElementById('gImp'); if (f) f.focus(); }
  enviar('guardarGasto', [g]);
  toast('✓ Gasto guardado' + (enMes ? '' : ' en ' + g.fecha.slice(0, 7)));
}
function modalGasto(id) {
  const g = D.gastos.find(x => x.ID === id); if (!g) return;
  const cats = categorias();
  abrir(`<h2>Editar gasto</h2>
    <label>Categoría</label><select id="mCat">${cats.map(c => `<option value="${esc(normTxt(c['Ítem']))}" ${normTxt(c['Ítem']) === normTxt(g['Categoría']) ? 'selected' : ''}>${esc(c['Ítem'])}</option>`).join('')}</select>
    <label>Importe ($)</label><input id="mImp" type="number" step="0.01" inputmode="decimal" value="${g.Importe}">
    <label>Fecha</label><input id="mFec" type="date" value="${g.Fecha}">
    <label>Descripción</label><input id="mDes" value="${esc(g['Descripción'] || '')}">
    <div class="acc"><button class="btn sec2" onclick="cerrar()">Cancelar</button><button class="btn" onclick="guardarGasto('${id}')">Guardar</button></div>`);
}
function borrarGasto(id) {
  const g0 = D.gastos.find(x => x.ID === id); if (!g0) return;
  confirmar('Eliminar gasto', g0['Categoría'] + ' · ' + fmt(g0.Importe), () => borrarGastoOk(id), 'Eliminar', true);
}
function borrarGastoOk(id) {
  const g = D.gastos.find(x => x.ID === id); if (!g) return;
  D.gastos = D.gastos.filter(x => x.ID !== id); resincronizarLocal(g['Categoría']); render();
  enviar('borrarGasto', [id]); toast('Gasto eliminado');
}

const ORDENES = [['original', 'Como en el Sheet'], ['nombre', 'Nombre (A-Z)'], ['importe', 'Importe (mayor a menor)'], ['vence', 'Vencimiento'], ['medio', 'Medio de pago'], ['pendientes', 'Pendientes primero']];
let ORDEN = (() => { try { return localStorage.getItem('finOrden') || 'original'; } catch (e) { return 'original'; } })();
function cambiarOrden(v) { ORDEN = v; try { localStorage.setItem('finOrden', v); } catch (e) {} render(); }
function ordenar(lista) {
  const nom = (a, b) => String(a['Ítem']).localeCompare(String(b['Ítem']), 'es');
  const imp = i => aARS(i.Presupuestado, i.Moneda);
  const ven = i => num(i['Vence (día)']) || 99;
  const f = {
    nombre: nom,
    importe: (a, b) => imp(b) - imp(a),
    vence: (a, b) => ven(a) - ven(b) || nom(a, b),
    medio: (a, b) => String(a['Medio de pago'] || '~').localeCompare(String(b['Medio de pago'] || '~'), 'es') || nom(a, b),
    pendientes: (a, b) => (a.Listo === true) - (b.Listo === true) || ven(a) - ven(b)
  }[ORDEN];
  return f ? lista.slice().sort(f) : lista;
}

function vPresupuesto() {
  const c = calc();
  const ing = sec('Ingreso');
  let h = `<div class="card"><h2>Ingreso del mes</h2>
    <div class="fila">
      <div class="campo"><label>Ingreso total (US$)</label><input class="inp" id="iPres" type="number" step="1" inputmode="decimal" value="${c.presUSD || ''}" onchange="guardarMes()"></div>
      <div class="campo"><label>Dólar del mes (US$1 = $)</label><input class="inp" id="iCot" type="number" step="0.01" inputmode="decimal" value="${cot() || ''}" onchange="guardarMes()"></div>
    </div>
    <div class="grande" style="margin-top:10px">${fmt(c.ingresoARS)}</div>
    <table style="margin-top:6px">
      ${ing.filter(i => !esLeo(i)).map(i => `<tr><td><a href="#" onclick="modalItem('${i.ID}');return false">${esc(i['Ítem'])}</a> <span class="mut">(${i.Moneda})</span></td><td class="n">${fmt(i.Presupuestado, i.Moneda)}</td><td class="n mut">${fmt(aUSD(i.Presupuestado, i.Moneda), 'USD')}</td></tr>`).join('')}
      <tr><td>LEO <span class="mut">(calculado)</span></td><td class="n">${fmt(c.leoUSD * cot())}</td><td class="n mut">${fmt(c.leoUSD, 'USD')}</td></tr>
    </table>
    ${c.leoUSD < 0 ? '<div class="aviso">Los otros ingresos superan el total del mes.</div>' : ''}</div>`;

  const bloque = (s, titulo) => {
    const its = ordenar(sec(s));
    if (!its.length) return '';
    const tot = its.reduce((a, i) => a + aARS(i.Presupuestado, i.Moneda), 0);
    return `<div class="sec"><span>${titulo}</span><span>${fmt(tot)}</span></div>` + its.map(tarjetaItem).join('');
  };
  h += `<div class="fila" style="justify-content:flex-end;margin:14px 2px -6px"><label class="mut" for="selOrden">Ordenar por</label>
    <select class="inp" id="selOrden" style="width:auto" onchange="cambiarOrden(this.value)">${ORDENES.map(o => `<option value="${o[0]}" ${o[0] === ORDEN ? 'selected' : ''}>${o[1]}</option>`).join('')}</select></div>`;
  h += bloque('Servicios e impuestos', 'Servicios e impuestos');
  h += bloque('Consumibles', 'Consumibles');
  h += bloque('Jubilación', 'Jubilación / retiro');

  const pctOk = Math.abs(c.pctTotal - 1) < 0.0001;
  h += `<div class="sec"><span>Ahorro</span><span>${fmt(c.ahorroUSD, 'USD')}</span></div>
  <div class="card">
    <div class="mut">Lo que sobra: ingreso − gastos − jubilación</div>
    <div class="grande ${c.ahorro < 0 ? 'neg' : 'pos'}">${fmt(c.ahorroUSD, 'USD')} <span class="mut" style="font-size:14px;font-weight:600">${fmt(c.ahorro)} · ${c.ingresoARS ? fP.format(c.ahorro / c.ingresoARS * 100) : 0}% del ingreso</span></div>
    <table style="margin-top:8px"><tr><th>Meta</th><th class="n">%</th><th class="n">US$</th></tr>
    ${c.metas.map(m => `<tr><td>${esc(m.meta)} <span class="mut">${esc(m.cuenta)}</span></td>
      <td class="n"><input class="inp pct" type="number" step="1" min="0" max="100" inputmode="decimal" value="${fP.format(m.pct * 100).replace(',', '.')}" onchange="guardarPct('${esc(m.meta)}', this.value)"></td>
      <td class="n">${fmt(m.asignado, 'USD')}</td></tr>`).join('')}
    <tr class="tot"><td>Total</td><td class="n ${pctOk ? '' : 'neg'}">${fP.format(c.pctTotal * 100)}%</td><td class="n">${fmt(c.ahorroUSD * c.pctTotal, 'USD')}</td></tr></table>
    ${pctOk ? '' : '<div class="aviso">Los porcentajes deberían sumar 100%.</div>'}
  </div>`;
  h += bloque('Pago desde ahorros', 'Pagos desde ahorros');
  return h + `<div class="acc"><button class="btn" onclick="modalItem()">➕ Agregar ítem</button></div>`;
}

function vTransfer() {
  const g = {};
  D.items.filter(i => i['Sección'] !== 'Ingreso' && i['Medio de pago']).forEach(i => {
    const k = i['Medio de pago'] + '|' + i.Moneda;
    g[k] = g[k] || { key: k, medio: i['Medio de pago'], mon: i.Moneda, tot: 0 };
    g[k].tot += Number(i.Presupuestado) || 0;
  });
  const filas = Object.values(g).sort((a, b) => a.mon.localeCompare(b.mon) || b.tot - a.tot);
  const hechos = D.mesInfo.transferidos || [];
  const listos = filas.filter(f => hechos.indexOf(f.key) >= 0).length;
  return `<div class="card"><h2>A transferir <span class="mut">${listos} de ${filas.length} hechas</span></h2><table>
    ${filas.map(f => { const on = hechos.indexOf(f.key) >= 0; return `<tr>
      <td style="width:36px"><input type="checkbox" class="chk" ${on ? 'checked' : ''} onchange="marcarTransf('${esc(f.key)}', this.checked)"></td>
      <td style="${on ? 'color:var(--mut);text-decoration:line-through' : ''}"><b>${esc(f.medio)}</b>${f.mon === 'USD' ? ' <span class="chip">US$</span>' : ''}</td>
      <td class="n" style="${on ? 'color:var(--mut)' : ''}"><b>${fmt(f.tot, f.mon)}</b></td></tr>`; }).join('')}
  </table></div>`;
}

function vAhorros() {
  const sm = saldosMetas(), st = estadoAporte(sm);
  const tot = k => sm.reduce((a, s) => a + s[k], 0);
  const boton = st === 'ok' ? `<button class="btn ok" disabled>✓ Aporte de ${D.mes} confirmado</button>`
    : st === 'cambio' ? `<button class="btn" onclick="confirmarAporte()">Actualizar aporte de ${D.mes}</button>`
    : `<button class="btn" onclick="confirmarAporte()">Confirmar aporte de ${D.mes}</button>`;
  const mesDe = a => String(a.ID).indexOf('A-') === 0 ? String(a.ID).slice(2, 9) : String(a.Fecha).slice(0, 7);
  const delMes = D.ahorros.filter(a => mesDe(a) === D.mes).sort((a, b) => String(b.Fecha).localeCompare(String(a.Fecha)));
  return `<div class="card"><h2>Metas de ahorro (US$) <button class="btn sm" onclick="modalMeta()">➕ Nueva meta</button></h2><table>
    <tr><th>Meta</th><th class="n">Anterior</th><th class="n">Ahorro</th><th class="n">Nuevo</th><th></th></tr>
    ${sm.map(s => `<tr><td><b>${esc(s.meta)}</b><div class="mut">${esc(s.cuenta)}</div></td>
      <td class="n">${fmtN(s.anterior)}</td>
      <td class="n ${s.aAhorrar < 0 ? 'neg' : 'pos'}">${signoU(s.aAhorrar)}${fmtN(s.aAhorrar)}${s.manualMes ? `<div class="mut">extra ${signoU(s.manualMes)}${fmtN(s.manualMes)}</div>` : ''}</td>
      <td class="n"><b>${fmtN(s.nuevo)}</b></td>
      <td class="n" style="width:36px"><button class="ico" title="Editar meta" onclick="modalMeta('${esc(s.meta)}')">✏️</button></td></tr>`).join('')}
    <tr class="tot"><td>Total</td><td class="n">${fmtN(tot('anterior'))}</td><td class="n">${signoU(tot('aAhorrar'))}${fmtN(tot('aAhorrar'))}</td><td class="n">${fmtN(tot('nuevo'))}</td><td></td></tr>
  </table>
  <div class="mut" style="margin-top:6px">Saldo anterior = cierre del mes previo. ${st === 'pendiente' ? 'El saldo nuevo es una proyección hasta que confirmes el aporte.' : st === 'cambio' ? 'Cambiaron montos del mes después de confirmar: actualizá el aporte.' : ''}</div>
  <div class="acc">${boton}</div></div>
  <div class="card"><h2>Movimientos de ${D.mes} <button class="btn sm" onclick="modalMov('ahorro')">➕ Extra</button></h2>
    <div class="mut" style="margin-bottom:4px">Aportes confirmados (🔒) y movimientos extra, como usar vacaciones para un viaje.</div>
    <table>${delMes.map(a => String(a.ID).indexOf('A-') === 0
      ? `<tr><td style="width:50px" class="mut">${esc(String(a.Fecha).slice(8, 10) + '/' + String(a.Fecha).slice(5, 7))}</td><td>${esc(a.Meta)}<div class="mut">Aporte ${esc(D.mes)} confirmado</div></td><td class="n ${a['Importe USD'] < 0 ? 'neg' : 'pos'}">${fmt(a['Importe USD'], 'USD')}</td><td class="n" style="width:64px" title="Se corrige con el botón Actualizar aporte">🔒</td></tr>`
      : filaMov('ahorro', a, a.Meta, a['Importe USD'], 'USD')).join('') || '<tr><td class="mut">Sin movimientos este mes.</td></tr>'}</table></div>`;
}

function filaMov(tipo, m, cuenta, imp, mon, saldo) {
  const f = String(m.Fecha);
  return `<tr><td style="width:50px" class="mut">${esc(f.slice(8, 10) + '/' + f.slice(5, 7))}${saldo !== undefined ? '<br>' + esc(f.slice(0, 4)) : ''}</td>
    <td>${esc(cuenta)}<div class="mut">${esc(m['Descripción'])}</div></td>
    <td class="n"><span class="${imp < 0 ? 'neg' : 'pos'}">${fmt(imp, mon)}</span>${saldo !== undefined ? `<div class="mut" title="Saldo de ${esc(cuenta)} después de este movimiento">Saldo ${fmt(saldo, mon)}</div>` : ''}</td>
    <td class="n" style="width:64px"><button class="ico" onclick="modalMov('${tipo}','${m.ID}')">✏️</button><button class="ico" onclick="borrarMov('${tipo}','${m.ID}')">🗑️</button></td></tr>`;
}

function vCuentas() {
  const cs = saldosCuentas();
  const total = cs.reduce((a, c) => a + (c.usd || 0), 0);
  const faltan = cs.filter(c => c.saldo === null).length;
  const monDe = n => (D.cuentas.find(c => c.Cuenta === n) || {}).Moneda;
  return `<div class="card"><h2>Cuentas <button class="btn sm" onclick="modalCuenta()">➕ Nueva cuenta</button></h2><table>
    <tr><th>Cuenta</th><th class="n">Saldo</th><th class="n">US$</th><th></th></tr>
    ${cs.map(c => `<tr><td><b>${esc(c.Cuenta)}</b><div class="mut">${esc(c.Tipo)} · ${esc(c.Moneda)}</div></td>
      <td class="n">${c.saldo === null ? '<span class="mut">sin cargar</span>' : fmt(c.saldo, c.Moneda)}</td>
      <td class="n">${c.usd === null ? '—' : fmtN(c.usd)}</td>
      <td class="n" style="width:64px"><button class="ico" title="Editar cuenta" onclick="modalCuenta('${esc(c.Cuenta)}')">✏️</button><button class="ico" title="Eliminar cuenta" onclick="eliminarCuenta('${esc(c.Cuenta)}')">🗑️</button></td></tr>`).join('')}
    <tr class="tot"><td>Total</td><td></td><td class="n">${fmt(total, 'USD')}</td><td></td></tr>
  </table>
  <div class="mut" style="margin-top:6px">EUR → US$: ${D.eurusd ? Number(D.eurusd).toFixed(4).replace('.', ',') + ' (cotización del día)' : 'sin cotización'}.${faltan ? ' Hay cuentas sin saldo inicial: se cargan en la pestaña Cuentas del Sheet.' : ''}</div></div>
  ${cardMovCuentas(monDe)}`;
}

/* Movimientos de cuentas: filtros, orden por fecha y saldo de la cuenta después de cada movimiento */
const FMOV = { cuenta: '', moneda: '', periodo: '', orden: 'desc', todos: false };
const MESES_TXT = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
function filtroMov(k, v) { FMOV[k] = v; if (k !== 'todos') FMOV.todos = false; render(); }
function saldosAcumulados() {
  // Para cada cuenta: saldo inicial + movimientos en orden de fecha (a igual fecha, en el orden en que se cargaron)
  const out = {};
  const orden = D.movimientos.map((m, i) => ({ m, i })).sort((a, b) => String(a.m.Fecha).localeCompare(String(b.m.Fecha)) || a.i - b.i);
  const acc = {};
  D.cuentas.forEach(c => acc[c.Cuenta] = num(c['Saldo inicial']) || 0);
  orden.forEach(({ m }) => {
    acc[m.Cuenta] = (acc[m.Cuenta] || 0) + (Number(m.Importe) || 0);
    out[m.ID] = acc[m.Cuenta];
  });
  return out;
}
function cardMovCuentas(monDe) {
  const sal = saldosAcumulados();
  const cuentas = D.cuentas.map(c => c.Cuenta);
  const monedas = [...new Set(D.cuentas.map(c => c.Moneda).filter(Boolean))];
  const meses = [...new Set(D.movimientos.map(m => String(m.Fecha).slice(0, 7)).filter(x => /^\d{4}-\d{2}$/.test(x)))].sort().reverse();
  const anios = [...new Set(meses.map(x => x.slice(0, 4)))];
  const nomMes = x => MESES_TXT[Number(x.slice(5, 7)) - 1] + ' ' + x.slice(0, 4);
  const lista = D.movimientos.map((m, i) => ({ m, i })).filter(({ m }) =>
    (!FMOV.cuenta || m.Cuenta === FMOV.cuenta) &&
    (!FMOV.moneda || monDe(m.Cuenta) === FMOV.moneda) &&
    (!FMOV.periodo || String(m.Fecha).indexOf(FMOV.periodo) === 0));
  const dir = FMOV.orden === 'asc' ? 1 : -1;
  lista.sort((a, b) => dir * (String(a.m.Fecha).localeCompare(String(b.m.Fecha)) || a.i - b.i));
  const LIM = 50, ver = FMOV.todos ? lista : lista.slice(0, LIM);
  const monsLista = [...new Set(lista.map(({ m }) => monDe(m.Cuenta)))];
  const total = monsLista.length === 1 ? lista.reduce((a, { m }) => a + (Number(m.Importe) || 0), 0) : null;
  const sel = (k, opciones, todos) => `<select class="inp" onchange="filtroMov('${k}', this.value)">${todos === null ? '' : `<option value="">${todos}</option>`}${opciones.map(o => `<option value="${esc(o[0])}" ${o[0] === FMOV[k] ? 'selected' : ''}>${esc(o[1])}</option>`).join('')}</select>`;
  const hayFiltro = FMOV.cuenta || FMOV.moneda || FMOV.periodo;
  return `<div class="card"><h2>Movimientos <button class="btn sm" onclick="modalMov('cuenta')">➕ Agregar</button></h2>
    <div class="filtros">
      ${sel('cuenta', cuentas.map(c => [c, c]), 'Todas las cuentas')}
      ${sel('moneda', monedas.map(c => [c, c]), 'Todas las monedas')}
      ${sel('periodo', anios.flatMap(a => [[a, 'Todo ' + a]].concat(meses.filter(x => x.slice(0, 4) === a).map(x => [x, nomMes(x)]))), 'Todos los períodos')}
      ${sel('orden', [['desc', 'Más nuevos primero'], ['asc', 'Más viejos primero']], null)}
      ${hayFiltro ? `<button class="btn sec2 sm" onclick="Object.assign(FMOV,{cuenta:'',moneda:'',periodo:'',todos:false});render()">Limpiar</button>` : ''}
    </div>
    <table>
    ${ver.map(({ m }) => filaMov('cuenta', m, m.Cuenta, m.Importe, monDe(m.Cuenta), sal[m.ID])).join('') || `<tr><td class="mut">${hayFiltro ? 'No hay movimientos con estos filtros.' : 'Sin movimientos.'}</td></tr>`}
    ${lista.length ? `<tr class="tot"><td colspan="2">${lista.length} movimiento${lista.length === 1 ? '' : 's'}</td><td class="n">${total === null ? '<span class="mut">varias monedas</span>' : fmt(total, monsLista[0])}</td><td></td></tr>` : ''}
  </table>
  ${lista.length > ver.length ? `<div style="text-align:center;margin-top:8px"><button class="btn sec2 sm" onclick="filtroMov('todos', true)">Mostrar los ${lista.length} movimientos</button></div>` : ''}</div>`;
}

/* ---------- Acciones ---------- */
function actualizarLocal(id, campos) { const i = D.items.find(x => x.ID === id); if (i) Object.assign(i, campos); }

function guardarReal(id, val) {
  const v = val === '' ? '' : Number(val);
  actualizarLocal(id, { 'Pagado real': v }); render();
  enviar('guardarItem', [{ ID: id, 'Pagado real': v }]);
}
function marcar(id, on) {
  const i = D.items.find(x => x.ID === id);
  const campos = { Listo: on };
  if (on && num(i['Pagado real']) === null) campos['Pagado real'] = i.Presupuestado;
  actualizarLocal(id, campos); render();
  enviar('guardarItem', [Object.assign({ ID: id }, campos)]); toast(on ? 'Marcado como pagado' : 'Desmarcado');
}
function guardarMes() {
  const p = Number(document.getElementById('iPres').value), u = Number(document.getElementById('iCot').value);
  D.mesInfo.pres = p; D.mesInfo.usd = u; render();
  enviar('guardarMes', [D.mes, u, p]);
}
function guardarPct(meta, v) {
  const m = D.metas.find(x => x.Meta === meta); const p = (Number(v) || 0) / 100;
  if (m) m['% del ahorro'] = p; render();
  enviar('guardarPorcentaje', [meta, p]);
}
function marcarTransf(key, on) {
  const l = (D.mesInfo.transferidos || []).filter(x => x !== key); if (on) l.push(key);
  D.mesInfo.transferidos = l; render();
  enviar('marcarTransferido', [D.mes, key, on]);
}
function confirmarAporte() {
  const sm = saldosMetas();
  const aportes = sm.map(s => ({ meta: s.meta, usd: Math.round(s.aAhorrar * 100) / 100 }));
  const texto = sm.map(s => s.meta + ': ' + signoU(s.aAhorrar) + fmt(s.aAhorrar, 'USD')).join('\n');
  confirmar('Confirmar el aporte de ' + D.mes, texto, () => {
    const mes = D.mes;
    aportes.forEach(a => {
      const id = 'A-' + mes + '-' + a.meta;
      const fila = { ID: id, Fecha: hoyISO(), Meta: a.meta, 'Descripción': 'Aporte ' + mes + ' (confirmado)', 'Importe USD': a.usd, 'Mes aporte': mes };
      const ex = D.ahorros.find(x => x.ID === id);
      if (ex) Object.assign(ex, fila); else D.ahorros.push(fila);
    });
    render();
    enviar('confirmarAporte', [mes, aportes]); toast('✓ Aporte confirmado');
  }, 'Confirmar');
}

function abrir(html) { document.getElementById('mbox').innerHTML = html; document.getElementById('modal').classList.add('on'); }
function cerrar() { document.getElementById('modal').classList.remove('on'); }
/* Confirmaciones dentro de la app (las ventanitas del navegador pueden quedar bloqueadas). */
let CONF_CB = null;
function confirmar(titulo, texto, accion, etiqueta, peligro) {
  CONF_CB = accion;
  abrir(`<h2>${esc(titulo)}</h2><div style="white-space:pre-line;margin-top:8px;line-height:1.5">${esc(texto)}</div>
    <div class="acc"><button class="btn sec2" onclick="cerrar()">Cancelar</button><button class="btn ${peligro ? 'del' : ''}" onclick="aceptarConf()">${esc(etiqueta || 'Aceptar')}</button></div>`);
}
function aceptarConf() { const f = CONF_CB; CONF_CB = null; cerrar(); if (f) f(); }
function aviso(titulo, texto) {
  abrir(`<h2>${esc(titulo)}</h2><div style="white-space:pre-line;margin-top:8px;line-height:1.5">${esc(texto)}</div>
    <div class="acc"><button class="btn" onclick="cerrar()">Entendido</button></div>`);
}
document.getElementById('modal').onclick = e => { if (e.target.id === 'modal') cerrar(); };
const val = id => document.getElementById(id).value;
const opts = (arr, sel) => arr.map(x => `<option ${x === sel ? 'selected' : ''}>${esc(x)}</option>`).join('');

function modalItem(id) {
  const i = D.items.find(x => x.ID === id) || { 'Sección': 'Servicios e impuestos', Moneda: 'ARS' };
  const medios = [...new Set(D.medios.concat(i['Medio de pago'] ? [i['Medio de pago']] : []))];
  abrir(`<h2>${id ? 'Editar ítem' : 'Nuevo ítem'}</h2>
    <label>Sección</label><select id="fSec" onchange="verCuotas()">${opts(SECCIONES, i['Sección'])}</select>
    <label>Ítem</label><input id="fIt" value="${esc(i['Ítem'] || '')}">
    <label>Medio de pago</label><select id="fMed"><option value="">Sin medio de pago</option>${opts(medios, i['Medio de pago'])}</select>
    <label>Comentario</label><input id="fCom" value="${esc(i.Comentario || '')}">
    <label>Vence (día del mes)</label><input id="fVen" type="number" min="1" max="31" value="${i['Vence (día)'] || ''}">
    <label>Moneda</label><select id="fMon">${opts(['ARS', 'USD'], i.Moneda)}</select>
    <label>Presupuestado</label><input id="fPre" type="number" step="0.01" inputmode="decimal" value="${i.Presupuestado ?? ''}">
    <label>Mes anterior</label><input id="fAnt" type="number" step="0.01" inputmode="decimal" value="${i['Mes anterior'] ?? ''}">
    <div id="bloqueGastos"><label style="display:flex;gap:10px;align-items:center;font-size:14px;color:var(--tx);margin-top:14px"><input type="checkbox" id="fEg" style="width:22px;height:22px" ${i['En gastos'] === true ? 'checked' : ''} onchange="this.dataset.tocado=1"> Aparece en la pestaña Gastos</label>
      <div class="mut">El "Pagado" pasa a ser la suma de los gastos que cargues ahí.</div></div>
    <div id="bloqueAhorro">
      <label>Sale del ahorro de</label><select id="fMeta"><option></option>${opts(D.metas.map(m => m.Meta), i.Meta)}</select>
      <div class="fila"><div class="campo"><label>Cantidad de cuotas</label><input id="fTot" type="number" min="1" value="${i['Total cuotas'] || ''}" placeholder="1 = pago único"></div>
      <div class="campo"><label>Cuota actual</label><input id="fCuo" type="number" min="1" value="${i.Cuota || ''}"></div></div>
    </div>
    <div class="acc">${id ? `<button class="btn del" onclick="borrar('${id}')">Borrar</button>` : ''}
      <button class="btn sec2" onclick="cerrar()">Cancelar</button><button class="btn" onclick="guardarModal('${id || ''}')">Guardar</button></div>`);
  verCuotas();
}
function verCuotas() {
  document.getElementById('bloqueAhorro').style.display = val('fSec') === 'Pago desde ahorros' ? 'block' : 'none';
  const eg = GASTOS_SEC.indexOf(val('fSec')) >= 0;
  document.getElementById('bloqueGastos').style.display = eg ? 'block' : 'none';
  const chk = document.getElementById('fEg');
  if (eg && val('fSec') === 'Consumibles' && !chk.dataset.tocado) chk.checked = true;
}
function guardarModal(id) {
  const n = x => x === '' ? '' : Number(x);
  const esAh = val('fSec') === 'Pago desde ahorros';
  let tot = esAh ? n(val('fTot')) : '', cuo = esAh ? n(val('fCuo')) : '';
  if (tot === 1) { tot = ''; cuo = ''; }
  if (tot && !cuo) cuo = 1;
  if (tot && cuo > tot) return toast('La cuota actual no puede superar la cantidad de cuotas');
  const item = { Mes: D.mes, 'Sección': val('fSec'), 'Ítem': val('fIt').trim(), 'Medio de pago': val('fMed'),
    Comentario: val('fCom'), 'Vence (día)': n(val('fVen')), Moneda: val('fMon'), Presupuestado: n(val('fPre')),
    'Mes anterior': n(val('fAnt')), Meta: esAh ? val('fMeta') : '', Cuota: cuo, 'Total cuotas': tot,
    'En gastos': GASTOS_SEC.indexOf(val('fSec')) >= 0 && document.getElementById('fEg').checked };
  if (!item['Ítem']) return toast('Poné un nombre');
  if (esAh && !item.Meta) return toast('Elegí de qué ahorro sale');
  cerrar();
  const local = id ? D.items.find(x => x.ID === id) : null;
  const nuevoId = id || uid();
  const pedido = Object.assign({ ID: nuevoId }, item, id ? {} : { nuevo: true });
  if (local) Object.assign(local, item);
  else D.items.push(Object.assign({}, item, { ID: nuevoId, Listo: false, 'Pagado real': '' }));
  render();
  enviar('guardarItem', [pedido]); toast('Guardado');
}
function borrar(id) {
  const i = D.items.find(x => x.ID === id) || {};
  confirmar('Borrar ítem', '¿Borrar "' + (i['Ítem'] || '') + '" de ' + D.mes + '?', () => {
    D.items = D.items.filter(x => x.ID !== id); render();
    enviar('borrarItem', [id]); toast('Borrado');
  }, 'Borrar', true);
}

function modalMesNuevo() {
  abrir(`<h2>Crear el mes siguiente a ${D.mes}</h2>
    <div class="mut">Copia los ítems, pasa lo pagado a "Mes anterior", avanza las cuotas y quita las que terminan.</div>
    <label>Ingreso total (US$)</label><input id="mPres" type="number" step="1" value="${D.mesInfo.pres || ''}">
    <label>Dólar del 1° del mes (US$1 = $)</label><input id="mCot" type="number" step="0.01" value="${cot() || ''}">
    <div class="acc"><button class="btn sec2" onclick="cerrar()">Cancelar</button><button class="btn" onclick="crearMes()">Crear</button></div>`);
}
function crearMes() {
  const u = Number(val('mCot')), p = Number(val('mPres'));
  if (!u || !p) return toast('Completá el ingreso y la cotización');
  // Crear un mes toca muchas filas: se hace solo con conexión y sin cambios pendientes.
  if (!cfg || cola.length || !enLinea) return toast('Para crear el mes necesitás conexión y que no haya cambios sin enviar');
  cerrar(); toast('Creando mes…');
  post('crearMesSiguiente', [D.mes, u, p]).then(r => {
    if (!r || !r.ok) return toast('No se pudo crear el mes: ' + ((r && r.error) || 'error'));
    ultSync = new Date(); mostrar(r.r); toast('Mes ' + r.r.mes + ' creado');
  }).catch(() => { enLinea = false; setEstado(); toast('Sin conexión: el mes no se creó'); });
}

function modalMeta(nombre) {
  const m = D.metas.find(x => x.Meta === nombre) || {};
  const cuentas = [...new Set(D.cuentas.map(c => c.Cuenta).concat(m.Cuenta ? [m.Cuenta] : []))];
  const pct = m['% del ahorro'] === undefined || m['% del ahorro'] === '' ? '' : String(Math.round(Number(m['% del ahorro']) * 10000) / 100);
  abrir(`<h2>${nombre ? 'Editar meta' : 'Nueva meta'}</h2>
    <label>Nombre</label><input id="tN" value="${esc(m.Meta || '')}" placeholder="Ej: MUDANZA">
    <label>Cuenta donde se guarda</label><select id="tC"><option value="">Sin cuenta</option>${opts(cuentas, m.Cuenta)}</select>
    <label>% del ahorro mensual</label><input id="tP" type="number" step="1" min="0" max="100" inputmode="decimal" value="${pct}" placeholder="0">
    <label>Saldo inicial (US$)</label><input id="tS" type="number" step="0.01" inputmode="decimal" value="${m['Saldo inicial USD'] ?? ''}" placeholder="0">
    <div class="mut">Lo que ya tenía la meta antes de los aportes y movimientos cargados en la app.${nombre ? ' Si cambiás el nombre, se actualiza también en los movimientos y en los pagos desde ahorros.' : ''}</div>
    <div class="acc"><button class="btn sec2" onclick="cerrar()">Cancelar</button><button class="btn" onclick="guardarMeta('${esc(nombre || '')}')">${nombre ? 'Guardar' : 'Crear'}</button></div>`);
}
function guardarMeta(anterior) {
  const nombre = normTxt(val('tN'));
  const pctTxt = val('tP'), salTxt = val('tS');
  const pct = (Number(pctTxt) || 0) / 100;
  if (!nombre) return toast('Poné un nombre');
  if (pct < 0 || pct > 1) return toast('El porcentaje tiene que estar entre 0 y 100');
  if (D.metas.some(x => normTxt(x.Meta) === nombre && x.Meta !== anterior)) return toast('Ya existe una meta llamada ' + nombre);
  const campos = { Meta: nombre, Cuenta: val('tC'), '% del ahorro': pct, 'Saldo inicial USD': salTxt === '' ? 0 : Number(salTxt) };
  cerrar();
  const local = anterior ? D.metas.find(x => x.Meta === anterior) : null;
  if (local) Object.assign(local, campos); else D.metas.push(campos);
  if (anterior && anterior !== nombre) {
    D.ahorros.forEach(a => {
      if (a.Meta !== anterior) return;
      a.Meta = nombre;
      const id = String(a.ID);
      if (/^A-\d{4}-\d{2}-/.test(id) && id.slice(10) === anterior) a.ID = id.slice(0, 10) + nombre;
    });
    D.items.forEach(i => { if (i.Meta === anterior) i.Meta = nombre; });
  }
  render();
  enviar('guardarMeta', [{ anterior: anterior || '', meta: nombre, cuenta: campos.Cuenta, pct: pct, saldo: campos['Saldo inicial USD'], nuevo: !anterior }]);
  toast(anterior ? 'Meta guardada' : 'Meta ' + nombre + ' creada');
}

function modalCuenta(nombre) {
  const c = nombre ? (D.cuentas.find(x => x.Cuenta === nombre) || {}) : {};
  const mon = [['USD', 'Dólares (US$)'], ['ARS', 'Pesos ($)'], ['EUR', 'Euros (€)']];
  const tieneMovs = nombre && D.movimientos.some(m => m.Cuenta === nombre);
  abrir(`<h2>${nombre ? 'Editar cuenta' : 'Nueva cuenta'}</h2>
    <label>Nombre</label><input id="cN" placeholder="Ej: BRUBANK" value="${esc(c.Cuenta || '')}">
    <label>Moneda</label><select id="cM">${mon.map(o => `<option value="${o[0]}" ${o[0] === c.Moneda ? 'selected' : ''}>${o[1]}</option>`).join('')}</select>
    <label>Tipo (opcional)</label><input id="cT" placeholder="Ej: Banco, Billetera, Inversión" value="${esc(c.Tipo || '')}">
    <label>${nombre ? 'Saldo inicial' : 'Saldo actual'}</label><input id="cS" type="number" step="0.01" inputmode="decimal" placeholder="0" value="${c['Saldo inicial'] ?? ''}">
    ${nombre ? `<div class="mut">El saldo inicial es lo que tenía la cuenta antes de los movimientos cargados en la app.${tieneMovs ? ' Si cambiás el nombre, se actualiza también en sus movimientos y en las metas.' : ''}</div>` : ''}
    <div class="acc"><button class="btn sec2" onclick="cerrar()">Cancelar</button><button class="btn" onclick="guardarCuenta('${esc(nombre || '')}')">${nombre ? 'Guardar' : 'Crear'}</button></div>`);
}
function guardarCuenta(anterior) {
  const c = { cuenta: val('cN').trim(), moneda: val('cM'), tipo: val('cT').trim(), saldo: val('cS') };
  if (!c.cuenta) return toast('Poné un nombre');
  const nombre = c.cuenta.toUpperCase();
  if (D.cuentas.some(x => normTxt(x.Cuenta) === nombre && x.Cuenta !== anterior)) return toast('Ya existe una cuenta llamada ' + nombre);
  cerrar();
  if (anterior) {
    const local = D.cuentas.find(x => x.Cuenta === anterior);
    if (local) Object.assign(local, { Cuenta: nombre, Moneda: c.moneda, Tipo: c.tipo, 'Saldo inicial': c.saldo === '' ? '' : Number(c.saldo) });
    if (anterior !== nombre) {
      D.movimientos.forEach(m => { if (m.Cuenta === anterior) m.Cuenta = nombre; });
      D.metas.forEach(m => { if (m.Cuenta === anterior) m.Cuenta = nombre; });
      if (FMOV.cuenta === anterior) FMOV.cuenta = nombre;
    }
    render();
    c.anterior = anterior; c.cuenta = nombre;
    enviar('editarCuenta', [c]); toast('Cuenta guardada');
    return;
  }
  D.cuentas.push({ Cuenta: nombre, Moneda: c.moneda, Tipo: c.tipo, 'Saldo inicial': c.saldo === '' ? '' : Number(c.saldo) });
  render();
  c.nuevo = true;
  enviar('agregarCuenta', [c]); toast('Cuenta ' + nombre + ' creada');
}
function eliminarCuenta(nombre) {
  const c = saldosCuentas().find(x => x.Cuenta === nombre);
  if (c && c.saldo !== null && Math.abs(c.saldo) >= 0.005) {
    aviso('No se puede eliminar', 'No se puede eliminar ' + nombre + ' porque tiene saldo ' + (c.saldo > 0 ? 'positivo' : 'negativo') + ' (' + fmt(c.saldo, c.Moneda) + ').\n\nPrimero llevá el saldo a cero.');
    return;
  }
  confirmar('Eliminar cuenta', '¿Eliminar la cuenta ' + nombre + '? También se borran sus movimientos.', () => {
    D.cuentas = D.cuentas.filter(x => x.Cuenta !== nombre);
    D.movimientos = D.movimientos.filter(m => m.Cuenta !== nombre);
    if (FMOV.cuenta === nombre) FMOV.cuenta = '';
    render();
    enviar('eliminarCuenta', [nombre]); toast('Cuenta eliminada');
  }, 'Eliminar', true);
}

function modalMov(tipo, id) {
  const lista = tipo === 'ahorro' ? D.ahorros : D.movimientos;
  const m = lista.find(x => x.ID === id) || {};
  const opciones = tipo === 'ahorro' ? D.metas.map(x => x.Meta) : D.cuentas.map(x => x.Cuenta);
  const actual = tipo === 'ahorro' ? m.Meta : m.Cuenta;
  const imp = tipo === 'ahorro' ? m['Importe USD'] : m.Importe;
  abrir(`<h2>${id ? 'Editar' : 'Nuevo'} movimiento ${tipo === 'ahorro' ? 'de ahorro (US$)' : 'de cuenta'}</h2>
    <label>Fecha</label><input id="vF" type="date" value="${m.Fecha || hoyISO()}">
    <label>${tipo === 'ahorro' ? 'Meta' : 'Cuenta'}</label><select id="vC">${opts(opciones, actual)}</select>
    <label>Descripción</label><input id="vD" value="${esc(m['Descripción'] || '')}">
    <label>Importe (positivo entra, negativo sale)</label><input id="vI" type="number" step="0.01" inputmode="decimal" value="${imp ?? ''}">
    <div class="acc"><button class="btn sec2" onclick="cerrar()">Cancelar</button><button class="btn" onclick="guardarMov('${tipo}','${id || ''}')">Guardar</button></div>`);
}
function guardarMov(tipo, id) {
  const m = { id: id || '', fecha: val('vF'), cuenta: val('vC'), descripcion: val('vD'), importe: val('vI') };
  if (!Number(m.importe)) return toast('Falta el importe');
  cerrar();
  const lista = tipo === 'ahorro' ? D.ahorros : D.movimientos;
  const fec = m.fecha || hoyISO();
  const fila = tipo === 'ahorro'
    ? { Fecha: fec, Meta: m.cuenta, 'Descripción': m.descripcion, 'Importe USD': Number(m.importe) }
    : { Fecha: fec, Cuenta: m.cuenta, 'Descripción': m.descripcion, Importe: Number(m.importe) };
  let local = id ? lista.find(x => x.ID === id) : null;
  if (!id) { m.id = uid(); m.nuevo = true; }
  if (local) Object.assign(local, fila); else { local = Object.assign({ ID: m.id }, fila); lista.push(local); }
  render();
  enviar('guardarMovimiento', [tipo, m]); toast('Guardado');
}
function borrarMov(tipo, id) {
  confirmar('Eliminar movimiento', '¿Eliminar este movimiento?', () => {
    if (tipo === 'ahorro') D.ahorros = D.ahorros.filter(x => x.ID !== id);
    else D.movimientos = D.movimientos.filter(x => x.ID !== id);
    render();
    enviar('borrarMovimiento', [tipo, id]); toast('Eliminado');
  }, 'Eliminar', true);
}

/* ---------- Arranque ----------
   Muestra al instante lo último guardado en este dispositivo, manda los cambios pendientes y actualiza. */
document.getElementById('selMes').onchange = e => cargar(e.target.value);
document.getElementById('bSync').onclick = () => { estadoClave = false; refrescar(); };
document.getElementById('bSet').onclick = modalAjustes;
const OJO = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/></svg>';
const OJO_NO = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19m-6.72-1.07a3 3 0 1 1-4.24-4.24"/><line x1="1" y1="1" x2="23" y2="23"/></svg>';
function aplicarOculto() {
  document.body.classList.toggle('ocul', OCULTO);
  const b = document.getElementById('bEye');
  b.innerHTML = OCULTO ? OJO_NO : OJO;
  b.setAttribute('aria-label', OCULTO ? 'Mostrar importes' : 'Ocultar importes');
  b.title = b.getAttribute('aria-label');
}
document.getElementById('bEye').onclick = () => { OCULTO = !OCULTO; try { localStorage.setItem('finanzas_oculto', OCULTO ? '1' : '0'); } catch (e) {} aplicarOculto(); render(); };
aplicarOculto();
window.addEventListener('online', () => { enLinea = true; refrescar(); });
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && !ocupado()) refrescar(); });
(() => {
  const g = lsGet(LS_DATA, null);
  if (g && g.meses) {
    CACHE = g.meses;
    if (CACHE[g.mes] && CACHE[g.mes].items) mostrar(CACHE[g.mes]);
  }
  setEstado();
  if (!cfg) { document.getElementById('carga').textContent = 'Configurá la conexión con el servidor para empezar.'; modalAjustes(); return; }
  cargar(D ? D.mes : '');
})();
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
