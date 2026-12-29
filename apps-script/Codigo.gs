/**
 * Finanzas App - Apps Script (backend) - v4
 * Servidor de datos de la app instalable (GitHub Pages), igual que la cartera de retiro:
 *   GET  ?accion=leer&clave=...&mes=AAAA-MM      -> datos del mes
 *   POST {clave, usuario, accion: 'llamar', fn, args}  -> ejecuta una de las funciones de ACCIONES
 * La clave se guarda en Configuración del proyecto -> Propiedades de la secuencia de comandos -> CLAVE.
 * Implementar como Aplicación web: Ejecutar como "Yo", acceso "Cualquier persona".
 */

const HOJAS = {
  PRES: 'Presupuesto',
  CUENTAS: 'Cuentas',
  METAS: 'Metas',
  MOV: 'Movimientos',
  AHO: 'AhorrosMov',
  COT: 'Cotizaciones',
  MEDIOS: 'Medios',
  CONFIG: 'Config',
  GASTOS: 'Gastos'
};

/** Categorías de gastos diarios y el ítem del presupuesto que alimentan. */
const CATEGORIAS = [
  { nombre: 'Súper, carnicería y verdulería', item: 'CONSUMO (SUPER + CARNICERIA + VERDULERIA)' },
  { nombre: 'Rotisería, peñas y restaurantes', item: 'CONSUMO (ROTISERIA/PEÑAS/RESTAURANTES)' },
  { nombre: 'Varios', item: 'VARIOS' },
  { nombre: 'Combustible motos', item: 'COMBUSTIBLE MOTOS' },
  { nombre: 'Combustible auto', item: 'COMBUSTIBLE AUTO' },
  { nombre: 'Bidones de agua', item: 'BIDONES AGUA' }
];
const norm_ = s => String(s || '').trim().toUpperCase();
const VERSION_DATOS = 5;

/* ---------- Servidor de datos (la app de GitHub Pages llama acá) ---------- */

/** Funciones que la app puede pedir por POST. Ninguna otra se puede llamar desde afuera. */
const ACCIONES = {
  guardarItem: (...a) => guardarItem(...a),
  borrarItem: (...a) => borrarItem(...a),
  guardarMes: (...a) => guardarMes(...a),
  guardarPorcentaje: (...a) => guardarPorcentaje(...a),
  guardarMeta: (...a) => guardarMeta(...a),
  marcarTransferido: (...a) => marcarTransferido(...a),
  crearMesSiguiente: (...a) => crearMesSiguiente(...a),
  guardarGasto: (...a) => guardarGasto(...a),
  borrarGasto: (...a) => borrarGasto(...a),
  confirmarAporte: (...a) => confirmarAporte(...a),
  agregarCuenta: (...a) => agregarCuenta(...a),
  eliminarCuenta: (...a) => eliminarCuenta(...a),
  editarCuenta: (...a) => editarCuenta(...a),
  guardarMovimiento: (...a) => guardarMovimiento(...a),
  borrarMovimiento: (...a) => borrarMovimiento(...a)
};

function json_(o) {
  return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON);
}

function claveOk_(clave) {
  const k = PropertiesService.getScriptProperties().getProperty('CLAVE');
  if (!k) throw new Error('Falta configurar la propiedad CLAVE en el proyecto de Apps Script');
  if (String(clave || '') !== k) throw new Error('Clave incorrecta');
}

function doGet(e) {
  const p = (e && e.parameter) || {};
  if (!p.accion) {
    // Sin acción: mientras el archivo Index exista en el proyecto, sigue mostrando la app vieja.
    try {
      return HtmlService.createHtmlOutputFromFile('Index').setTitle('Finanzas')
        .addMetaTag('viewport', 'width=device-width, initial-scale=1')
        .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.ALLOWALL);
    } catch (err) {
      return json_({ ok: true, app: 'Finanzas', mensaje: 'Servidor de datos de Finanzas' });
    }
  }
  try {
    claveOk_(p.clave);
    if (p.accion === 'leer') return json_(Object.assign({ ok: true }, getDatos(p.mes || '')));
    throw new Error('Acción desconocida: ' + p.accion);
  } catch (err) {
    return json_({ ok: false, error: err.message || String(err) });
  }
}

function doPost(e) {
  try {
    const b = JSON.parse((e && e.postData && e.postData.contents) || '{}');
    claveOk_(b.clave);
    USUARIO_ = String(b.usuario || '').trim();
    if (b.accion !== 'llamar' || !Object.prototype.hasOwnProperty.call(ACCIONES, b.fn)) throw new Error('Acción desconocida: ' + (b.fn || b.accion));
    const r = ACCIONES[b.fn].apply(null, Array.isArray(b.args) ? b.args : []);
    return json_({ ok: true, r: r === undefined ? null : r });
  } catch (err) {
    return json_({ ok: false, error: err.message || String(err) });
  }
}

/* ---------- Utilidades ---------- */

function ss_() { return SpreadsheetApp.getActive(); }
let TZ_ = null;
/** Zona horaria guardada en memoria: antes se pedía al Sheet en cada celda con fecha. */
function tz_() { return TZ_ || (TZ_ = ss_().getSpreadsheetTimeZone()); }
function hoja_(n) {
  const sh = ss_().getSheetByName(n);
  if (!sh) throw new Error('No existe la pestaña "' + n + '"');
  return sh;
}
/** Nombre que manda la app (Ajustes -> Tu nombre); si no hay, el mail de la sesión. */
let USUARIO_ = '';
function usuario_() {
  if (USUARIO_) return USUARIO_;
  try { return Session.getActiveUser().getEmail() || ''; } catch (e) { return ''; }
}
function id_() { return Utilities.getUuid().replace(/-/g, '').slice(0, 10); }

function mesTxt_(v) {
  if (v instanceof Date) return Utilities.formatDate(v, tz_(), 'yyyy-MM');
  return String(v || '').trim();
}

/** Lee una pestaña como lista de objetos usando la fila de encabezados. */
function leer_(nombre) {
  const sh = hoja_(nombre);
  const v = sh.getDataRange().getValues();
  const h = v.shift().map(String);
  const out = [];
  v.forEach((r, i) => {
    if (r.join('') === '') return;
    const o = { _fila: i + 2 };
    h.forEach((k, j) => {
      let x = r[j];
      if (k === 'Mes' || k === 'Mes aporte') x = mesTxt_(x);
      else if (x instanceof Date) x = Utilities.formatDate(x, tz_(), 'yyyy-MM-dd');
      o[k] = x;
    });
    out.push(o);
  });
  return out;
}

function encabezados_(nombre) {
  const sh = hoja_(nombre);
  return sh.getRange(1, 1, 1, sh.getLastColumn()).getValues()[0].map(String);
}

function asegurarColumnas_(nombre, cols) {
  const sh = hoja_(nombre);
  const h = encabezados_(nombre);
  cols.forEach(c => {
    if (h.indexOf(c) < 0) { h.push(c); sh.getRange(1, h.length).setValue(c).setFontWeight('bold'); }
  });
}

/** Agrega filas (objetos) a una pestaña respetando el orden de encabezados. */
function agregar_(nombre, objs) {
  if (!objs.length) return;
  const sh = hoja_(nombre);
  const h = encabezados_(nombre);
  const filas = objs.map(o => h.map(k => (o[k] === undefined ? '' : o[k])));
  const r0 = sh.getLastRow() + 1;
  h.forEach((k, j) => { if (k === 'Mes' || k === 'Mes aporte') sh.getRange(r0, j + 1, filas.length, 1).setNumberFormat('@'); });
  sh.getRange(r0, 1, filas.length, h.length).setValues(filas);
}

/** Cambia campos de la fila cuyo ID coincide. */
function actualizarFila_(nombre, id, campos) {
  const f = buscarFila_(nombre, id);
  if (f < 0) throw new Error('No encontré el registro');
  const sh = hoja_(nombre);
  const h = encabezados_(nombre);
  const fila = sh.getRange(f, 1, 1, h.length).getValues()[0];
  Object.keys(campos).forEach(k => { const j = h.indexOf(k); if (j >= 0 && campos[k] !== undefined) fila[j] = campos[k]; });
  h.forEach((k, j) => { if (k === 'Mes' || k === 'Mes aporte') sh.getRange(f, j + 1).setNumberFormat('@'); });
  sh.getRange(f, 1, 1, h.length).setValues([fila]);
}

function buscarFila_(nombre, id) {
  const sh = hoja_(nombre);
  if (sh.getLastRow() < 2) return -1;
  const ids = sh.getRange(2, 1, sh.getLastRow() - 1, 1).getValues();
  for (let i = 0; i < ids.length; i++) if (String(ids[i][0]) === String(id)) return i + 2;
  return -1;
}

function conLock_(fn) {
  const lock = LockService.getDocumentLock();
  lock.waitLock(20000);
  try { return fn(); } finally { lock.releaseLock(); }
}

function config_() {
  const out = {};
  leer_(HOJAS.CONFIG).forEach(r => out[r.Clave] = r.Valor);
  return out;
}
function setConfig_(clave, valor) {
  const sh = hoja_(HOJAS.CONFIG);
  const r = leer_(HOJAS.CONFIG).find(x => x.Clave === clave);
  if (r) sh.getRange(r._fila, 2).setValue(valor); else sh.appendRow([clave, valor]);
}

/* ---------- Migración de datos a v3 (corre una sola vez) ---------- */

function migrar_() {
  const ss = ss_();
  if (!ss.getSheetByName(HOJAS.GASTOS)) {
    const g = ss.insertSheet(HOJAS.GASTOS);
    g.getRange(1, 1, 1, 8).setValues([['ID', 'Fecha', 'Mes', 'Categoría', 'Descripción', 'Importe', 'Usuario', 'Registrado']]).setFontWeight('bold');
    g.getRange('C:C').setNumberFormat('@');
    g.setFrozenRows(1);
  }
  if (!ss.getSheetByName(HOJAS.CONFIG)) {
    const c = ss.insertSheet(HOJAS.CONFIG);
    c.getRange(1, 1, 1, 2).setValues([['Clave', 'Valor']]).setFontWeight('bold');
    c.getRange(2, 1, 2, 2).setValues([['EUR a USD (automático)', '=GOOGLEFINANCE("CURRENCY:EURUSD")'], ['Versión de datos', 0]]);
    c.setColumnWidth(1, 220);
  }
  const cfg = config_();
  const ver = Number(cfg['Versión de datos']) || 0;
  if (ver >= VERSION_DATOS) return;
  if (ver < 3) migrarV3_();
  if (ver < 4) migrarV4_();
  if (ver < 5) migrarV5_();
  setConfig_('Versión de datos', VERSION_DATOS);
}

function migrarV3_() {
  const ss = ss_();

  // Medios de pago (lista propia, separada de Cuentas)
  if (!ss.getSheetByName(HOJAS.MEDIOS)) {
    const m = ss.insertSheet(HOJAS.MEDIOS);
    m.getRange(1, 1, 1, 2).setValues([['Medio de pago', 'Notas']]).setFontWeight('bold');
    m.getRange(2, 1, 6, 2).setValues([
      ['GALICIA', ''], ['MERCADO PAGO', ''], ['PERSONAL PAY', ''],
      ['EMI', 'Mercado Pago de Emi'], ['DOLARAPP', ''], ['OTROS', 'Efectivo / varios']
    ]);
  }

  // Presupuesto: cuotas en columnas propias y medios corregidos
  asegurarColumnas_(HOJAS.PRES, ['Cuota', 'Total cuotas']);
  const sh = hoja_(HOJAS.PRES);
  const h = encabezados_(HOJAS.PRES);
  const datos = sh.getDataRange().getValues();
  const c = k => h.indexOf(k);
  for (let i = 1; i < datos.length; i++) {
    const r = datos[i];
    if (r.join('') === '') continue;
    const sec = r[c('Sección')];
    let nom = String(r[c('Ítem')]);
    if (sec === 'Pago desde ahorros') {
      const m = nom.match(/\s*\((\d+)\s*de\s*(\d+)\s*\)\s*/i);
      if (m) { r[c('Cuota')] = Number(m[1]); r[c('Total cuotas')] = Number(m[2]); nom = nom.replace(m[0], ' ').trim(); r[c('Ítem')] = nom; }
      if (/^aire joaqui/i.test(nom)) r[c('Medio de pago')] = 'DOLARAPP';
    }
    if (sec === 'Jubilación') r[c('Medio de pago')] = '';
  }
  sh.getRange(1, 1, datos.length, h.length).setValues(datos);
  sh.getRange(2, c('Mes') + 1, Math.max(datos.length - 1, 1), 1).setNumberFormat('@');

  // Cuentas: solo Wise, IOL, DolarApp, Efectivo (USD) y SFA (EUR)
  const ch = hoja_(HOJAS.CUENTAS);
  const prev = {};
  leer_(HOJAS.CUENTAS).forEach(x => prev[x.Cuenta] = x);
  const hoy = new Date();
  const filasC = [
    ['WISE', 'USD', 'Billetera', prev.WISE ? prev.WISE['Saldo inicial'] : '', hoy, ''],
    ['IOL', 'USD', 'InvertirOnline', prev.IOL ? prev.IOL['Saldo inicial'] : '', hoy, 'Completar saldo actual'],
    ['DOLARAPP', 'USD', 'Billetera', prev.DOLARAPP ? prev.DOLARAPP['Saldo inicial'] : '', hoy, ''],
    ['EFECTIVO', 'USD', 'Efectivo', '', hoy, 'Completar saldo actual'],
    ['SFA', 'EUR', 'Cuenta corriente del trabajo (me deben)', '', hoy, 'Completar saldo actual']
  ];
  if (ch.getLastRow() > 1) ch.getRange(2, 1, ch.getLastRow() - 1, ch.getLastColumn()).clearContent();
  ch.getRange(2, 1, filasC.length, 6).setValues(filasC);
  ch.getRange(2, 5, filasC.length, 1).setNumberFormat('dd/mm/yyyy');

  // Metas: solo Casa, Auto y Vacaciones, con saldo al 30/11
  const mh = hoja_(HOJAS.METAS);
  const pct = {};
  leer_(HOJAS.METAS).forEach(x => pct[x.Meta] = x['% del ahorro']);
  if (mh.getLastRow() > 1) mh.getRange(2, 1, mh.getLastRow() - 1, mh.getLastColumn()).clearContent();
  mh.getRange(2, 1, 3, 5).setValues([
    ['CASA', 'IOL', pct.CASA === undefined ? 0.4 : pct.CASA, 838.92, 'Saldo al 30/11/2026'],
    ['AUTO', 'IOL', pct.AUTO === undefined ? 0.1 : pct.AUTO, 667.17, 'Saldo al 30/11/2026'],
    ['VACACIONES', 'WISE', pct.VACACIONES === undefined ? 0.5 : pct.VACACIONES, 2457.60, 'Saldo al 30/11/2026']
  ]);
  mh.getRange(2, 3, 3, 1).setNumberFormat('0%');

  // AhorrosMov: borrar aportes de prueba y pagos automáticos de la v1
  asegurarColumnas_(HOJAS.AHO, ['Mes aporte']);
  const ah = hoja_(HOJAS.AHO);
  const av = ah.getDataRange().getValues();
  for (let i = av.length - 1; i >= 1; i--) {
    const id = String(av[i][0]), desc = String(av[i][3]);
    if (/^Aporte \d{4}-\d{2}$/.test(desc) || id.indexOf('P-') === 0) ah.deleteRow(i + 1);
  }

  // Cotizaciones = datos de cada mes
  asegurarColumnas_(HOJAS.COT, ['Presupuesto USD', 'Transferidos']);
  const cots = leer_(HOJAS.COT);
  const hc = encabezados_(HOJAS.COT);
  cots.forEach(x => {
    if (!Number(x['Presupuesto USD'])) hoja_(HOJAS.COT).getRange(x._fila, hc.indexOf('Presupuesto USD') + 1).setValue(2800);
  });

}

/** v4: tilde "En gastos" en el presupuesto; los gastos se guardan con el nombre del ítem. */
function migrarV4_() {
  asegurarColumnas_(HOJAS.PRES, ['En gastos']);
  const sh = hoja_(HOJAS.PRES);
  const h = encabezados_(HOJAS.PRES);
  const iIt = h.indexOf('Ítem'), iEg = h.indexOf('En gastos');
  const v = sh.getDataRange().getValues();
  const claves = CATEGORIAS.map(c => norm_(c.item));
  const col = v.map((r, i) => [i === 0 ? 'En gastos' : (r.join('') === '' ? '' : claves.indexOf(norm_(r[iIt])) >= 0)]);
  sh.getRange(1, iEg + 1, v.length, 1).setValues(col);
  const gs = hoja_(HOJAS.GASTOS);
  const hg = encabezados_(HOJAS.GASTOS);
  const iCat = hg.indexOf('Categoría');
  const gv = gs.getDataRange().getValues();
  for (let i = 1; i < gv.length; i++) {
    const c = CATEGORIAS.find(x => x.nombre === gv[i][iCat]);
    if (c) gs.getRange(i + 1, iCat + 1).setValue(norm_(c.item));
  }
}

/** v5: sección "Consumibles" con combustibles, rotisería, súper, varios y bidones (sin la palabra "consumo"). */
function migrarV5_() {
  const renombres = {
    'CONSUMO (ROTISERIA/PEÑAS/RESTAURANTES)': 'ROTISERIA, PEÑAS Y RESTAURANTES',
    'CONSUMO (SUPER + CARNICERIA + VERDULERIA)': 'SUPER, CARNICERIA Y VERDULERIA'
  };
  const mover = ['COMBUSTIBLE AUTO', 'COMBUSTIBLE MOTOS', 'ROTISERIA, PEÑAS Y RESTAURANTES', 'SUPER, CARNICERIA Y VERDULERIA', 'VARIOS', 'BIDONES AGUA'];
  const sh = hoja_(HOJAS.PRES);
  const h = encabezados_(HOJAS.PRES);
  const iSec = h.indexOf('Sección'), iIt = h.indexOf('Ítem');
  const v = sh.getDataRange().getValues();
  for (let i = 1; i < v.length; i++) {
    if (v[i].join('') === '' || v[i][iSec] !== 'Servicios e impuestos') continue;
    let nom = norm_(v[i][iIt]);
    if (renombres[nom]) { nom = renombres[nom]; v[i][iIt] = nom; }
    if (mover.indexOf(nom) >= 0) v[i][iSec] = 'Consumibles';
  }
  sh.getRange(1, iSec + 1, v.length, 1).setValues(v.map(r => [r[iSec]]));
  sh.getRange(1, iIt + 1, v.length, 1).setValues(v.map(r => [r[iIt]]));
  const gs = hoja_(HOJAS.GASTOS);
  const iCat = encabezados_(HOJAS.GASTOS).indexOf('Categoría');
  const gv = gs.getDataRange().getValues();
  for (let i = 1; i < gv.length; i++) {
    const n = renombres[norm_(gv[i][iCat])];
    if (n) gs.getRange(i + 1, iCat + 1).setValue(n);
  }
}

/* ---------- Lectura para la interfaz ---------- */

/** Corre la migración solo si hace falta: la versión queda anotada en las propiedades del documento (sin lock ni lecturas). */
function asegurarMigracion_() {
  const p = PropertiesService.getDocumentProperties();
  if (Number(p.getProperty('versionDatos')) >= VERSION_DATOS) return;
  conLock_(migrar_);
  p.setProperty('versionDatos', String(VERSION_DATOS));
}

function getDatos(mes) {
  asegurarMigracion_();
  const pres = leer_(HOJAS.PRES);
  const meses = Array.from(new Set(pres.map(p => p.Mes))).filter(Boolean).sort();
  if (!mes || meses.indexOf(mes) < 0) mes = meses[meses.length - 1];
  const cot = leer_(HOJAS.COT).find(c => c.Mes === mes) || {};
  const cfg = config_();
  const transf = leerTransf_(cot.Transferidos);
  return {
    usuario: usuario_(),
    mes: mes,
    meses: meses,
    mesInfo: {
      usd: Number(cot['USD a ARS']) || 0,
      pres: Number(cot['Presupuesto USD']) || 0,
      transferidos: transf
    },
    eurusd: Number(cfg['EUR a USD (automático)']) || Number(cot['EUR a USD']) || 0,
    items: pres.filter(p => p.Mes === mes),
    gastos: leer_(HOJAS.GASTOS).filter(g => g.Mes === mes),
    medios: leer_(HOJAS.MEDIOS).map(m => m['Medio de pago']).filter(Boolean),
    cuentas: leer_(HOJAS.CUENTAS),
    metas: leer_(HOJAS.METAS),
    movimientos: leer_(HOJAS.MOV),
    ahorros: leer_(HOJAS.AHO)
  };
}

/* ---------- Presupuesto ---------- */

const CAMPOS_ITEM = ['Sección', 'Ítem', 'Medio de pago', 'Comentario', 'Vence (día)',
  'Moneda', 'Presupuestado', 'Pagado real', 'Mes anterior', 'Listo', 'Meta', 'Cuota', 'Total cuotas', 'En gastos'];

/** Alta o edición. Si la app manda un ID nuevo (nuevo: true) se usa ese ID; si ya existe, se edita (reintentos sin duplicar). */
function guardarItem(item) {
  return conLock_(() => {
    if (!item.ID || (item.nuevo && buscarFila_(HOJAS.PRES, item.ID) < 0)) {
      const nuevo = { ID: item.ID || id_(), Mes: item.Mes };
      CAMPOS_ITEM.forEach(k => nuevo[k] = item[k] === undefined ? '' : item[k]);
      if (nuevo.Listo === '') nuevo.Listo = false;
      agregar_(HOJAS.PRES, [nuevo]);
      return nuevo.ID;
    }
    const campos = {};
    CAMPOS_ITEM.forEach(k => { if (item[k] !== undefined) campos[k] = item[k]; });
    actualizarFila_(HOJAS.PRES, item.ID, campos);
    return item.ID;
  });
}

function borrarItem(id) {
  return conLock_(() => {
    const f = buscarFila_(HOJAS.PRES, id);
    if (f > 0) hoja_(HOJAS.PRES).deleteRow(f);
    return true;
  });
}

/** Datos del mes: ingreso total en USD y cotización. */
function guardarMes(mes, usd, pres) {
  return conLock_(() => {
    const ex = leer_(HOJAS.COT).find(c => c.Mes === mes);
    const h = encabezados_(HOJAS.COT);
    if (ex) {
      const sh = hoja_(HOJAS.COT);
      if (usd !== undefined) sh.getRange(ex._fila, h.indexOf('USD a ARS') + 1).setValue(Number(usd) || '');
      if (pres !== undefined) sh.getRange(ex._fila, h.indexOf('Presupuesto USD') + 1).setValue(Number(pres) || '');
    } else {
      agregar_(HOJAS.COT, [{ Mes: mes, 'USD a ARS': Number(usd) || '', 'Presupuesto USD': Number(pres) || '' }]);
    }
    return true;
  });
}

function guardarPorcentaje(meta, pct) {
  return conLock_(() => {
    const r = leer_(HOJAS.METAS).find(m => m.Meta === meta);
    if (!r) throw new Error('No encontré la meta ' + meta);
    const h = encabezados_(HOJAS.METAS);
    hoja_(HOJAS.METAS).getRange(r._fila, h.indexOf('% del ahorro') + 1).setValue(Number(pct) || 0);
    return true;
  });
}

/** Lista de transferencias hechas ("MEDIO|MONEDA"), separadas por ";". Entiende también el formato viejo. */
function leerTransf_(v) {
  const s = String(v || '').trim();
  if (!s) return [];
  if (s.indexOf(';') >= 0) return s.split(';').filter(Boolean);
  const t = s.split('|'), out = [];
  for (let i = 0; i < t.length; i++) {
    if (t[i + 1] === 'ARS' || t[i + 1] === 'USD') { out.push(t[i] + '|' + t[i + 1]); i++; } else if (t[i]) out.push(t[i]);
  }
  return out;
}

function marcarTransferido(mes, medio, on) {
  return conLock_(() => {
    const r = leer_(HOJAS.COT).find(c => c.Mes === mes);
    if (!r) throw new Error('Falta el mes ' + mes + ' en Cotizaciones');
    const lista = leerTransf_(r.Transferidos).filter(x => x !== medio);
    if (on) lista.push(medio);
    const h = encabezados_(HOJAS.COT);
    hoja_(HOJAS.COT).getRange(r._fila, h.indexOf('Transferidos') + 1).setValue(lista.join(';'));
    return lista;
  });
}

/** Crea el mes siguiente: avanza las cuotas, pasa lo pagado a "Mes anterior" y copia el ingreso. */
function crearMesSiguiente(desde, cotUsd, presUsd) {
  // Devuelve directamente los datos del mes nuevo: una sola llamada en vez de dos.
  return getDatos(crearMes_(desde, cotUsd, presUsd));
}
function crearMes_(desde, cotUsd, presUsd) {
  return conLock_(() => {
    const pres = leer_(HOJAS.PRES);
    const [a, m] = desde.split('-').map(Number);
    const nuevo = m === 12 ? (a + 1) + '-01' : a + '-' + String(m + 1).padStart(2, '0');
    if (pres.some(p => p.Mes === nuevo)) throw new Error('El mes ' + nuevo + ' ya existe');
    const filas = [];
    pres.filter(p => p.Mes === desde).forEach(p => {
      let cuota = Number(p.Cuota) || '', total = Number(p['Total cuotas']) || '';
      if (total) {
        if (cuota >= total) return; // terminó: no pasa al mes siguiente
        cuota = cuota + 1;
      }
      const real = p['Pagado real'];
      filas.push({
        ID: id_(), Mes: nuevo, 'Sección': p['Sección'], 'Ítem': p['Ítem'],
        'Medio de pago': p['Medio de pago'], Comentario: p.Comentario,
        'Vence (día)': p['Vence (día)'], Moneda: p.Moneda,
        Presupuestado: p.Presupuestado, 'Pagado real': '',
        'Mes anterior': real === '' || real === null ? p.Presupuestado : real,
        Listo: false, Meta: p.Meta, Cuota: cuota, 'Total cuotas': total, 'En gastos': p['En gastos'] === true
      });
    });
    agregar_(HOJAS.PRES, filas);
    agregar_(HOJAS.COT, [{ Mes: nuevo, 'USD a ARS': Number(cotUsd) || '', 'Presupuesto USD': Number(presUsd) || '', Transferidos: '' }]);
    return nuevo;
  });
}

/* ---------- Gastos diarios ---------- */
/* Las categorías son los ítems del presupuesto del mes que tienen tildado "En gastos". */

function guardarGasto(g) {
  return conLock_(() => {
    const cat = norm_(g.categoria);
    if (!cat) throw new Error('Elegí una categoría');
    if (!(Number(g.importe) > 0)) throw new Error('El importe tiene que ser mayor a cero');
    const fecha = g.fecha ? new Date(g.fecha + 'T12:00:00') : new Date();
    const mes = Utilities.formatDate(fecha, tz_(), 'yyyy-MM');
    const campos = { Fecha: fecha, Mes: mes, 'Categoría': cat, 'Descripción': g.descripcion || '', Importe: Number(g.importe) };
    const tocar = [[mes, cat]];
    let id = g.id;
    if (id && !(g.nuevo && buscarFila_(HOJAS.GASTOS, id) < 0)) {
      const ant = leer_(HOJAS.GASTOS).find(x => String(x.ID) === String(id));
      if (ant) tocar.push([ant.Mes, norm_(ant['Categoría'])]);
      actualizarFila_(HOJAS.GASTOS, id, campos);
    } else {
      id = id || id_();
      agregar_(HOJAS.GASTOS, [Object.assign({ ID: id, Usuario: usuario_(), Registrado: new Date() }, campos)]);
    }
    return { id: id, mes: mes, items: sincronizar_(tocar) };
  });
}

function borrarGasto(id) {
  return conLock_(() => {
    const g = leer_(HOJAS.GASTOS).find(x => String(x.ID) === String(id));
    if (!g) return { items: [] };
    hoja_(HOJAS.GASTOS).deleteRow(g._fila);
    return { items: sincronizar_([[g.Mes, norm_(g['Categoría'])]]) };
  });
}

/** Para cada [mes, categoría]: suma los gastos y la pasa al "Pagado real" del ítem; lo tilda al llegar al presupuesto. */
function sincronizar_(pares) {
  const gastos = leer_(HOJAS.GASTOS);
  const items = leer_(HOJAS.PRES);
  const h = encabezados_(HOJAS.PRES);
  const sh = hoja_(HOJAS.PRES);
  const iReal = h.indexOf('Pagado real') + 1, iListo = h.indexOf('Listo') + 1;
  const hechos = {}, out = [];
  pares.forEach(([mes, cat]) => {
    const k = mes + '|' + cat;
    if (hechos[k]) return;
    hechos[k] = 1;
    const it = items.find(p => p.Mes === mes && norm_(p['Ítem']) === cat && p['En gastos'] === true);
    if (!it) return;
    const suma = gastos.filter(g => g.Mes === mes && norm_(g['Categoría']) === cat).reduce((a, g) => a + (Number(g.Importe) || 0), 0);
    const real = suma ? Math.round(suma * 100) / 100 : '';
    const listo = suma > 0 && suma >= (Number(it.Presupuestado) || 0);
    sh.getRange(it._fila, iReal).setValue(real);
    sh.getRange(it._fila, iListo).setValue(listo);
    out.push({ ID: it.ID, 'Pagado real': real, Listo: listo });
  });
  return out;
}

/* ---------- Ahorros ---------- */

/** Guarda (o corrige) el aporte del mes: una fila por meta con ID fijo, nunca se duplica. */
function confirmarAporte(mes, aportes) {
  return conLock_(() => {
    aportes.forEach(a => {
      const id = 'A-' + mes + '-' + a.meta;
      const usd = Math.round(Number(a.usd) * 100) / 100;
      const datos = { Fecha: new Date(), Meta: a.meta, 'Descripción': 'Aporte ' + mes + ' (confirmado)', 'Importe USD': usd, Usuario: usuario_(), Registrado: new Date(), 'Mes aporte': mes };
      if (buscarFila_(HOJAS.AHO, id) > 0) actualizarFila_(HOJAS.AHO, id, datos);
      else agregar_(HOJAS.AHO, [Object.assign({ ID: id }, datos)]);
    });
    return true;
  });
}

/* ---------- Metas de ahorro: alta y edición ---------- */

/**
 * m = { anterior, meta, cuenta, pct, saldo, nuevo }
 * anterior vacío = meta nueva. Si cambia el nombre, se renombra también en los movimientos
 * de ahorro (incluidos los aportes confirmados) y en los pagos desde ahorros del presupuesto.
 */
function guardarMeta(m) {
  return conLock_(() => {
    const nombre = norm_(m.meta);
    if (!nombre) throw new Error('Poné un nombre para la meta');
    const pct = Number(m.pct) || 0;
    if (pct < 0 || pct > 1) throw new Error('El porcentaje tiene que estar entre 0 y 100');
    const campos = { Meta: nombre, Cuenta: String(m.cuenta || '').trim(), '% del ahorro': pct,
      'Saldo inicial USD': m.saldo === '' || m.saldo === undefined || m.saldo === null ? 0 : Number(m.saldo) };
    const metas = leer_(HOJAS.METAS);
    const otra = metas.find(x => norm_(x.Meta) === nombre);
    const anterior = String(m.anterior || '');
    let fila = anterior ? metas.find(x => x.Meta === anterior) : null;
    if (!anterior) {
      if (otra && !m.nuevo) throw new Error('Ya existe una meta llamada ' + nombre);
      if (!otra) agregar_(HOJAS.METAS, [campos]);
      else fila = otra; // reintento de la misma alta: se actualiza
    } else {
      if (!fila && otra) fila = otra; // ya se había renombrado en un envío anterior
      if (!fila) throw new Error('No encontré la meta ' + anterior);
      if (otra && otra._fila !== fila._fila) throw new Error('Ya existe una meta llamada ' + nombre);
    }
    if (fila) {
      const sh = hoja_(HOJAS.METAS), h = encabezados_(HOJAS.METAS);
      // Solo se escriben las celdas que cambian (así no chocan con validaciones de celdas que no se tocaron)
      Object.keys(campos).forEach(k => {
        const j = h.indexOf(k);
        if (j < 0) return;
        const antes = fila[k], ahora = campos[k];
        const igual = typeof ahora === 'number' ? Math.abs((Number(antes) || 0) - ahora) < 1e-9 : String(antes === undefined ? '' : antes) === ahora;
        if (!igual) sh.getRange(fila._fila, j + 1).setValue(ahora);
      });
      if (fila.Meta !== nombre) renombrarMeta_(fila.Meta, nombre);
    }
    const jp = encabezados_(HOJAS.METAS).indexOf('% del ahorro');
    if (jp >= 0 && hoja_(HOJAS.METAS).getLastRow() > 1) hoja_(HOJAS.METAS).getRange(2, jp + 1, hoja_(HOJAS.METAS).getLastRow() - 1, 1).setNumberFormat('0%');
    return nombre;
  });
}

function renombrarMeta_(viejo, nuevo) {
  // Movimientos de ahorro: columna Meta y el ID de los aportes confirmados (A-AAAA-MM-META)
  const ah = hoja_(HOJAS.AHO), ha = encabezados_(HOJAS.AHO), ja = ha.indexOf('Meta');
  if (ah.getLastRow() > 1 && ja >= 0) {
    const n = ah.getLastRow() - 1;
    const ids = ah.getRange(2, 1, n, 1).getValues(), metas = ah.getRange(2, ja + 1, n, 1).getValues();
    let cambio = false;
    metas.forEach((r, i) => {
      if (r[0] !== viejo) return;
      r[0] = nuevo; cambio = true;
      const id = String(ids[i][0]);
      if (/^A-\d{4}-\d{2}-/.test(id) && id.slice(10) === viejo) ids[i][0] = id.slice(0, 10) + nuevo;
    });
    if (cambio) { ah.getRange(2, 1, n, 1).setValues(ids); ah.getRange(2, ja + 1, n, 1).setValues(metas); }
  }
  // Presupuesto: pagos desde ahorros de todos los meses
  const ps = hoja_(HOJAS.PRES), hp = encabezados_(HOJAS.PRES), jp = hp.indexOf('Meta');
  if (ps.getLastRow() > 1 && jp >= 0) {
    const r = ps.getRange(2, jp + 1, ps.getLastRow() - 1, 1);
    const v = r.getValues();
    if (v.some(x => x[0] === viejo)) r.setValues(v.map(x => [x[0] === viejo ? nuevo : x[0]]));
  }
}

/* ---------- Cuentas: alta, edición y baja ---------- */

function agregarCuenta(c) {
  return conLock_(() => {
    const nombre = String(c.cuenta || '').trim().toUpperCase();
    if (!nombre) throw new Error('Poné un nombre para la cuenta');
    if (['USD', 'EUR', 'ARS'].indexOf(c.moneda) < 0) throw new Error('Moneda inválida');
    const ex = leer_(HOJAS.CUENTAS).find(x => norm_(x.Cuenta) === nombre);
    if (ex && c.nuevo && ex.Moneda === c.moneda) return nombre; // reintento de la misma alta
    if (ex) throw new Error('Ya existe una cuenta llamada ' + nombre);
    hoja_(HOJAS.CUENTAS).appendRow([nombre, c.moneda, c.tipo || '', c.saldo === '' || c.saldo === undefined ? '' : Number(c.saldo), new Date(), '']);
    return nombre;
  });
}

/**
 * c = { anterior, cuenta, moneda, tipo, saldo }
 * Si cambia el nombre, se renombra también en los movimientos de la cuenta y en las metas.
 */
function editarCuenta(c) {
  return conLock_(() => {
    const anterior = String(c.anterior || '');
    const nombre = norm_(c.cuenta);
    if (!nombre) throw new Error('Poné un nombre para la cuenta');
    if (['USD', 'EUR', 'ARS'].indexOf(c.moneda) < 0) throw new Error('Moneda inválida');
    const cuentas = leer_(HOJAS.CUENTAS);
    const otra = cuentas.find(x => norm_(x.Cuenta) === nombre);
    let fila = cuentas.find(x => x.Cuenta === anterior);
    if (!fila && otra) fila = otra; // ya se había renombrado en un envío anterior
    if (!fila) throw new Error('No encontré la cuenta ' + anterior);
    if (otra && otra._fila !== fila._fila) throw new Error('Ya existe una cuenta llamada ' + nombre);
    const campos = { Cuenta: nombre, Moneda: c.moneda, Tipo: c.tipo || '',
      'Saldo inicial': c.saldo === '' || c.saldo === undefined || c.saldo === null ? '' : Number(c.saldo) };
    const sh = hoja_(HOJAS.CUENTAS), h = encabezados_(HOJAS.CUENTAS);
    Object.keys(campos).forEach(k => { const j = h.indexOf(k); if (j >= 0) sh.getRange(fila._fila, j + 1).setValue(campos[k]); });
    if (fila.Cuenta !== nombre) {
      renombrarColumna_(HOJAS.MOV, 'Cuenta', fila.Cuenta, nombre);
      renombrarColumna_(HOJAS.METAS, 'Cuenta', fila.Cuenta, nombre);
    }
    return nombre;
  });
}

function renombrarColumna_(hoja, col, viejo, nuevo) {
  const sh = hoja_(hoja), j = encabezados_(hoja).indexOf(col);
  if (j < 0 || sh.getLastRow() < 2) return;
  const r = sh.getRange(2, j + 1, sh.getLastRow() - 1, 1);
  const v = r.getValues();
  if (v.some(x => x[0] === viejo)) r.setValues(v.map(x => [x[0] === viejo ? nuevo : x[0]]));
}

function eliminarCuenta(nombre) {
  return conLock_(() => {
    const c = leer_(HOJAS.CUENTAS).find(x => x.Cuenta === nombre);
    if (!c) throw new Error('No encontré la cuenta');
    const movs = leer_(HOJAS.MOV).filter(m => m.Cuenta === nombre);
    const saldo = (Number(c['Saldo inicial']) || 0) + movs.reduce((a, m) => a + (Number(m.Importe) || 0), 0);
    if (Math.abs(saldo) >= 0.005) throw new Error('No se puede eliminar ' + nombre + ' porque tiene saldo distinto de cero (' + saldo.toFixed(2) + ' ' + c.Moneda + ')');
    const sh = hoja_(HOJAS.MOV);
    movs.map(m => m._fila).sort((x, y) => y - x).forEach(f => sh.deleteRow(f));
    hoja_(HOJAS.CUENTAS).deleteRow(c._fila);
    return true;
  });
}

/* ---------- Movimientos (cuentas y ahorros): alta, edición y baja ---------- */

function guardarMovimiento(tipo, m) {
  return conLock_(() => {
    const hoja = tipo === 'ahorro' ? HOJAS.AHO : HOJAS.MOV;
    const fecha = m.fecha ? new Date(m.fecha + 'T12:00:00') : new Date();
    const campos = tipo === 'ahorro'
      ? { Fecha: fecha, Meta: m.cuenta, 'Descripción': m.descripcion, 'Importe USD': Number(m.importe) }
      : { Fecha: fecha, Cuenta: m.cuenta, 'Descripción': m.descripcion, Importe: Number(m.importe) };
    let id = m.id;
    if (id && !(m.nuevo && buscarFila_(hoja, id) < 0)) {
      if (String(id).indexOf('A-') === 0) throw new Error('Los aportes confirmados se corrigen desde el botón del mes');
      actualizarFila_(hoja, id, campos);
    } else {
      id = id || id_();
      agregar_(hoja, [Object.assign({ ID: id, Usuario: usuario_(), Registrado: new Date() }, campos)]);
    }
    return id;
  });
}

function borrarMovimiento(tipo, id) {
  return conLock_(() => {
    const hoja = tipo === 'ahorro' ? HOJAS.AHO : HOJAS.MOV;
    const f = buscarFila_(hoja, id);
    if (f > 0) hoja_(hoja).deleteRow(f);
    return true;
  });
}
