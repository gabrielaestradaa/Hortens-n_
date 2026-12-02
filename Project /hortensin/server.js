// =====================================================
//  Maceta inteligente — API REST + página web
//  Node.js + Express + MySQL (mysql2)
//
//  Rutas para el ESP32:
//    POST /lecturas            manda una lectura de los sensores
//    GET  /riegos/pendiente    pregunta si alguien pidió un trago
//    POST /riegos/resultado    reporta cómo salió un riego
//
//  Rutas para la página web:
//    GET   /estado                 estado general (última lectura, ánimo, carta…)
//    GET   /lecturas?horas=24      lecturas para las gráficas
//    GET   /lecturas/recientes     últimas lecturas (tabla de Monitoreo)
//    GET   /cartas?tipo=aviso      buzón de cartas
//    PATCH /cartas/:id/leida       marca una carta como leída
//    POST  /cartas/leidas          marca todas como leídas
//    POST  /riegos/solicitud       botón "Darle un trago"
//    GET   /riegos                 historial de riegos + resumen
//    GET   /riegos/ultimo          último riego terminado
//    GET   /riegos/:id             estado de un riego (para seguir los 4 pasos)
// =====================================================

const express = require('express');
const path = require('path');
const os = require('os');
const mysql = require('mysql2/promise');
const config = require('./config');
const PLANTA = require('./public/js/planta');
const DATOS_CURIOSOS = require('./datos-curiosos');

const app = express();
app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

const pool = mysql.createPool({
  ...config.db,
  waitForConnections: true,
  connectionLimit: 5,
  decimalNumbers: true, // DECIMAL llega como número y no como texto
});

const MACETA = config.macetaId;

// Frases oficiales de resultado (columna riego.resultado)
const RESULTADOS = {
  llego: '¡Ya me llegó!',
  seca: 'Oí la bomba pero mi tierra sigue seca, revisa el depósito',
  adelantado: 'Alguien se me adelantó',
};
const SIN_RESPUESTA = 'Cancelado: el ESP32 no respondió';

// ---------- utilidades ----------

async function q(sql, params = []) {
  const [filas] = await pool.query(sql, params);
  return filas;
}

// Envuelve una ruta async para que los errores regresen JSON
const ruta = (fn) => (req, res) =>
  fn(req, res).catch((err) => {
    console.error('❌', err.message);
    res.status(500).json({ error: err.message });
  });

function animoDe(h) {
  if (h === null || h === undefined) return null;
  if (h < config.umbralCritico) return 'critico';
  if (h < config.umbralAviso) return 'sed';
  return 'feliz';
}

function numero(valor) {
  if (valor === null || valor === undefined || valor === '') return null;
  const n = Number(valor);
  return Number.isFinite(n) ? n : null;
}

function umbrales() {
  return {
    aviso: config.umbralAviso,
    critico: config.umbralCritico,
    lecturasParaAviso: config.lecturasParaAviso,
    minutosRecordatorio: config.minutosRecordatorio,
  };
}

// ---------- preparar la base de datos ----------
// Agrega lo que falta sin borrar nada:
//   carta.leida  -> para "cartas sin leer"
//   riego.estado -> pendiente / en_curso / terminado (para los 4 pasos)
//   maceta 1     -> la maceta del proyecto

async function columnaExiste(tabla, columna) {
  const r = await q(
    `SELECT COUNT(*) AS n FROM information_schema.COLUMNS
     WHERE TABLE_SCHEMA = DATABASE() AND LOWER(TABLE_NAME) = ? AND COLUMN_NAME = ?`,
    [tabla, columna]
  );
  return r[0].n > 0;
}

// Tablas del proyecto: se crean solas si no existen (por ejemplo, en otra compu)
const TABLAS = [
  `CREATE TABLE IF NOT EXISTS maceta (
     id INT AUTO_INCREMENT PRIMARY KEY,
     nombre VARCHAR(50) NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS lectura (
     id INT AUTO_INCREMENT PRIMARY KEY,
     maceta_id INT NOT NULL,
     fecha_hora DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
     temperatura_c DECIMAL(5,2),
     humedad_aire_pct DECIMAL(5,2),
     humedad_suelo_indice DECIMAL(5,2),
     FOREIGN KEY (maceta_id) REFERENCES maceta(id))`,
  `CREATE TABLE IF NOT EXISTS dato_curioso (
     id INT AUTO_INCREMENT PRIMARY KEY,
     emoji VARCHAR(10),
     texto VARCHAR(255) NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS carta (
     id INT AUTO_INCREMENT PRIMARY KEY,
     lectura_id INT NOT NULL,
     dato_id INT,
     tipo VARCHAR(20) NOT NULL,
     mensaje TEXT,
     fecha_hora DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
     leida BOOLEAN NOT NULL DEFAULT FALSE,
     FOREIGN KEY (lectura_id) REFERENCES lectura(id),
     FOREIGN KEY (dato_id) REFERENCES dato_curioso(id))`,
  `CREATE TABLE IF NOT EXISTS riego (
     id INT AUTO_INCREMENT PRIMARY KEY,
     maceta_id INT NOT NULL,
     carta_id INT,
     inicio DATETIME NOT NULL,
     fin DATETIME,
     origen VARCHAR(20) NOT NULL,
     humedad_antes DECIMAL(5,2),
     humedad_despues DECIMAL(5,2),
     resultado VARCHAR(100),
     estado VARCHAR(20) NOT NULL DEFAULT 'terminado',
     FOREIGN KEY (maceta_id) REFERENCES maceta(id),
     FOREIGN KEY (carta_id) REFERENCES carta(id))`,
];

async function crearBaseSiNoExiste() {
  const { database, ...sinBase } = config.db;
  const conexion = await mysql.createConnection(sinBase);
  try {
    const existe = await conexion.query('SHOW DATABASES LIKE ?', [database]);
    if (!existe[0].length) {
      await conexion.query(`CREATE DATABASE \`${database}\``);
      console.log(`🛠️  Se creó la base de datos "${database}"`);
    }
  } finally {
    await conexion.end();
  }
}

async function prepararBaseDeDatos() {
  await crearBaseSiNoExiste();
  for (const sql of TABLAS) await q(sql);

  if (!(await columnaExiste('carta', 'leida'))) {
    await q('ALTER TABLE carta ADD COLUMN leida BOOLEAN NOT NULL DEFAULT FALSE');
    console.log('🛠️  Se agregó la columna carta.leida');
  }
  if (!(await columnaExiste('carta', 'dato_id'))) {
    await q(`ALTER TABLE carta ADD COLUMN dato_id INT NULL AFTER lectura_id,
             ADD CONSTRAINT fk_carta_dato FOREIGN KEY (dato_id) REFERENCES dato_curioso(id)`);
    console.log('🛠️  Se agregó la columna carta.dato_id');
  }
  const datos = await q('SELECT COUNT(*) AS n FROM dato_curioso');
  if (datos[0].n === 0) {
    await q('INSERT INTO dato_curioso (emoji, texto) VALUES ?', [DATOS_CURIOSOS]);
    console.log(`💡 Se agregaron ${DATOS_CURIOSOS.length} datos curiosos`);
  }
  if (!(await columnaExiste('riego', 'estado'))) {
    await q("ALTER TABLE riego ADD COLUMN estado VARCHAR(20) NOT NULL DEFAULT 'terminado'");
    console.log('🛠️  Se agregó la columna riego.estado');
  }
  const m = await q('SELECT id, nombre FROM maceta WHERE id = ?', [MACETA]);
  if (!m.length) {
    await q('INSERT INTO maceta (id, nombre) VALUES (?, ?)', [MACETA, PLANTA.nombre]);
    console.log(`${PLANTA.emoji} Se registró la maceta "${PLANTA.nombre}" (id ${MACETA})`);
  } else if (m[0].nombre !== PLANTA.nombre) {
    await q('UPDATE maceta SET nombre = ? WHERE id = ?', [PLANTA.nombre, MACETA]);
    console.log(`${PLANTA.emoji} La maceta ahora se llama "${PLANTA.nombre}"`);
  }
}

// Cancela riegos que el ESP32 nunca terminó (por ejemplo, si estaba apagado)
async function limpiarRiegosAtorados() {
  await q(
    `UPDATE riego SET estado = 'terminado', fin = NOW(), resultado = ?
     WHERE maceta_id = ? AND estado IN ('pendiente', 'en_curso')
       AND inicio < NOW() - INTERVAL ? MINUTE`,
    [SIN_RESPUESTA, MACETA, config.minutosMaxRiego]
  );
}

async function ultimaLectura() {
  const r = await q(
    `SELECT id, fecha_hora, temperatura_c, humedad_aire_pct, humedad_suelo_indice,
            TIMESTAMPDIFF(SECOND, fecha_hora, NOW()) AS segundos
     FROM lectura WHERE maceta_id = ?
     ORDER BY fecha_hora DESC, id DESC LIMIT 1`,
    [MACETA]
  );
  return r[0] || null;
}

// Escoge un dato curioso al azar que no haya salido en las últimas 10 cartas
async function datoAlAzar() {
  let r = await q(
    `SELECT id FROM dato_curioso
     WHERE id NOT IN (
       SELECT dato_id FROM (
         SELECT dato_id FROM carta WHERE dato_id IS NOT NULL ORDER BY id DESC LIMIT 10
       ) AS recientes
     )
     ORDER BY RAND() LIMIT 1`
  );
  if (!r.length) r = await q('SELECT id FROM dato_curioso ORDER BY RAND() LIMIT 1');
  return r.length ? r[0].id : null;
}

async function crearCarta(lecturaId, tipo, titulo, cuerpo) {
  // El mensaje se guarda como: primera línea = título, resto = cuerpo
  const datoId = await datoAlAzar();
  const r = await q('INSERT INTO carta (lectura_id, dato_id, tipo, mensaje) VALUES (?, ?, ?, ?)', [
    lecturaId,
    datoId,
    tipo,
    `${titulo}\n${cuerpo}`,
  ]);
  return r.insertId;
}

// Carta de aviso: N lecturas seguidas debajo del umbral de aviso
async function revisarAviso() {
  const n = config.lecturasParaAviso;
  const ult = await q(
    `SELECT id, humedad_suelo_indice AS h FROM lectura
     WHERE maceta_id = ? ORDER BY fecha_hora DESC, id DESC LIMIT ?`,
    [MACETA, n]
  );
  if (ult.length < n) return;
  if (!ult.every((l) => l.h !== null && Number(l.h) < config.umbralAviso)) return;

  // No escribir si ya hay un riego en camino o uno que acaba de terminar
  const riegos = await q(
    `SELECT id FROM riego WHERE maceta_id = ?
       AND (estado IN ('pendiente', 'en_curso') OR fin > NOW() - INTERVAL 10 MINUTE)
     LIMIT 1`,
    [MACETA]
  );
  if (riegos.length) return;

  // No escribir si hay una carta de aviso sin leer o una reciente ("Recordarme después")
  const reciente = await q(
    `SELECT c.id FROM carta c JOIN lectura l ON l.id = c.lectura_id
     WHERE l.maceta_id = ? AND c.tipo = 'aviso'
       AND (c.leida = FALSE OR c.fecha_hora > NOW() - INTERVAL ? MINUTE)
     LIMIT 1`,
    [MACETA, config.minutosRecordatorio]
  );
  if (reciente.length) return;

  const h = Number(ult[0].h);
  await crearCarta(
    ult[0].id,
    'aviso',
    'Querido humano, ¿me das un traguito?',
    `Mi tierra está en ${h} de 100 y ya van ${n} lecturas seguidas debajo de ${config.umbralAviso}. ` +
      'Todavía aguanto, pero un traguito de agua me caería muy bien. ¿Me echas la mano?'
  );
  console.log(`💌 ${PLANTA.nombre} escribió una carta de aviso (humedad ${h})`);
}

// ---------- rutas del ESP32 ----------

// El ESP32 manda una lectura cada minuto
app.post(
  '/lecturas',
  ruta(async (req, res) => {
    const b = req.body || {};
    const suelo = numero(b.humedad_suelo_indice);
    const temp = numero(b.temperatura_c);
    const aire = numero(b.humedad_aire_pct);
    if (suelo === null) {
      return res.status(400).json({ error: 'Falta humedad_suelo_indice (número de 0 a 100)' });
    }
    const r = await q(
      `INSERT INTO lectura (maceta_id, temperatura_c, humedad_aire_pct, humedad_suelo_indice)
       VALUES (?, ?, ?, ?)`,
      [MACETA, temp, aire, suelo]
    );
    await revisarAviso();
    // Se regresan los umbrales para que el ESP32 use los mismos que la página
    res.json({ ok: true, id: r.insertId, animo: animoDe(suelo), umbrales: umbrales() });
  })
);

// El ESP32 pregunta si alguien pidió un trago desde la página
app.get(
  '/riegos/pendiente',
  ruta(async (req, res) => {
    await limpiarRiegosAtorados();
    const r = await q(
      `SELECT id FROM riego WHERE maceta_id = ? AND estado = 'pendiente'
       ORDER BY inicio, id LIMIT 1`,
      [MACETA]
    );
    if (!r.length) return res.json({ pendiente: false });
    await q("UPDATE riego SET estado = 'en_curso', inicio = NOW() WHERE id = ?", [r[0].id]);
    res.json({ pendiente: true, id: r[0].id, umbrales: umbrales() });
  })
);

// El ESP32 reporta cómo salió un riego (pedido o automático)
//   { id, humedad_antes, humedad_despues, resultado: 'llego' | 'seca' | 'adelantado' }
//   Riego automático: sin id y con origen: 'automatico'
app.post(
  '/riegos/resultado',
  ruta(async (req, res) => {
    const b = req.body || {};
    const clave = b.resultado;
    if (!Object.hasOwn(RESULTADOS, clave)) {
      return res.status(400).json({ error: "resultado debe ser 'llego', 'seca' o 'adelantado'" });
    }
    const antes = numero(b.humedad_antes);
    const despues = numero(b.humedad_despues);
    const frase = RESULTADOS[clave];
    let id = numero(b.id);
    let origen = 'carta';

    if (id) {
      const r = await q('SELECT id, origen FROM riego WHERE id = ? AND maceta_id = ?', [id, MACETA]);
      if (!r.length) return res.status(404).json({ error: `No existe el riego ${id}` });
      origen = r[0].origen;
      await q(
        `UPDATE riego SET fin = NOW(), humedad_antes = ?, humedad_despues = ?,
                resultado = ?, estado = 'terminado' WHERE id = ?`,
        [antes, despues, frase, id]
      );
    } else {
      origen = 'automatico';
      const duracion = Math.max(0, numero(b.duracion_s) || 0);
      const r = await q(
        `INSERT INTO riego (maceta_id, carta_id, inicio, fin, origen, humedad_antes,
                            humedad_despues, resultado, estado)
         VALUES (?, NULL, NOW() - INTERVAL ? SECOND, NOW(), 'automatico', ?, ?, ?, 'terminado')`,
        [MACETA, duracion, antes, despues, frase]
      );
      id = r.insertId;
    }

    // La planta escribe una carta con el resultado
    let lectura = await ultimaLectura();
    if (!lectura) {
      const r = await q('INSERT INTO lectura (maceta_id, humedad_suelo_indice) VALUES (?, ?)', [
        MACETA,
        despues,
      ]);
      lectura = { id: r.insertId };
    }

    if (origen === 'automatico') {
      const cuerpo =
        clave === 'seca'
          ? `Mi tierra bajó a ${antes} de 100 (nivel crítico) y me serví solito, pero sigo en ${despues}. Revisa el depósito, porfa.`
          : `Mi tierra bajó a ${antes} de 100 (nivel crítico), así que me serví solito. Ahora estoy en ${despues}.`;
      await crearCarta(lectura.id, 'automatico', 'Me serví un traguito', cuerpo);
    } else {
      const cuerpos = {
        llego: `Pasé de ${antes} a ${despues} de humedad. ¡Gracias por el traguito! Ya me siento fresquecito.`,
        seca: `La bomba sonó, pero mi tierra solo pasó de ${antes} a ${despues}. Creo que el depósito está vacío o la manguera se salió. ¿Le echas un ojo?`,
        adelantado: `Cuando llegó tu pedido mi tierra ya estaba en ${antes} de 100, así que no hizo falta regar.`,
      };
      await crearCarta(lectura.id, 'resultado', frase, cuerpos[clave]);
    }

    console.log(`💧 Riego ${id} (${origen}): ${frase} [${antes} → ${despues}]`);
    res.json({ ok: true, id });
  })
);

// ---------- rutas de la página web ----------

app.get(
  '/estado',
  ruta(async (req, res) => {
    await limpiarRiegosAtorados();
    const lectura = await ultimaLectura();
    const h = lectura ? numero(lectura.humedad_suelo_indice) : null;

    const cartas = await q(
      `SELECT c.id, c.tipo, c.mensaje, c.fecha_hora, c.leida, l.humedad_suelo_indice,
              d.emoji AS dato_emoji, d.texto AS dato_texto
       FROM carta c
       JOIN lectura l ON l.id = c.lectura_id
       LEFT JOIN dato_curioso d ON d.id = c.dato_id
       WHERE l.maceta_id = ? ORDER BY c.fecha_hora DESC, c.id DESC LIMIT 1`,
      [MACETA]
    );
    const sinLeer = await q(
      `SELECT COUNT(*) AS n FROM carta c JOIN lectura l ON l.id = c.lectura_id
       WHERE l.maceta_id = ? AND c.leida = FALSE`,
      [MACETA]
    );
    const activo = await q(
      `SELECT * FROM riego WHERE maceta_id = ? AND estado IN ('pendiente', 'en_curso')
       ORDER BY id DESC LIMIT 1`,
      [MACETA]
    );

    res.json({
      lectura,
      animo: animoDe(h),
      conectado: !!lectura && lectura.segundos < config.minutosSinSenal * 60,
      umbrales: umbrales(),
      ultimaCarta: cartas[0] || null,
      cartasSinLeer: sinLeer[0].n,
      riegoActivo: activo[0] || null,
    });
  })
);

// Lecturas agrupadas para las gráficas
app.get(
  '/lecturas',
  ruta(async (req, res) => {
    const opciones = { 1: 1, 6: 5, 24: 15, 168: 60 }; // horas -> minutos por punto
    const horas = opciones[req.query.horas] ? Number(req.query.horas) : 24;
    const minutosPorPunto = opciones[horas];

    const puntos = await q(
      `SELECT MIN(fecha_hora) AS momento,
              ROUND(AVG(humedad_suelo_indice), 1) AS suelo,
              ROUND(AVG(temperatura_c), 1) AS temp,
              ROUND(AVG(humedad_aire_pct), 1) AS aire
       FROM lectura
       WHERE maceta_id = ? AND fecha_hora >= NOW() - INTERVAL ? HOUR
       GROUP BY FLOOR(UNIX_TIMESTAMP(fecha_hora) / ?)
       ORDER BY momento`,
      [MACETA, horas, minutosPorPunto * 60]
    );
    const resumen = await q(
      `SELECT COUNT(*) AS lecturas,
              MIN(humedad_suelo_indice) AS suelo_min, MAX(humedad_suelo_indice) AS suelo_max,
              MIN(temperatura_c) AS temp_min, MAX(temperatura_c) AS temp_max,
              MIN(humedad_aire_pct) AS aire_min, MAX(humedad_aire_pct) AS aire_max
       FROM lectura WHERE maceta_id = ? AND fecha_hora >= NOW() - INTERVAL ? HOUR`,
      [MACETA, horas]
    );
    res.json({ horas, minutosPorPunto, puntos, resumen: resumen[0], umbrales: umbrales() });
  })
);

app.get(
  '/lecturas/recientes',
  ruta(async (req, res) => {
    const n = Math.min(Math.max(numero(req.query.n) || 10, 1), 100);
    const filas = await q(
      `SELECT id, fecha_hora, temperatura_c, humedad_aire_pct, humedad_suelo_indice
       FROM lectura WHERE maceta_id = ? ORDER BY fecha_hora DESC, id DESC LIMIT ?`,
      [MACETA, n]
    );
    res.json(filas.map((f) => ({ ...f, animo: animoDe(numero(f.humedad_suelo_indice)) })));
  })
);

app.get(
  '/cartas',
  ruta(async (req, res) => {
    const tipos = ['aviso', 'automatico', 'resultado'];
    const tipo = tipos.includes(req.query.tipo) ? req.query.tipo : null;
    const filas = await q(
      `SELECT c.id, c.tipo, c.mensaje, c.fecha_hora, c.leida, c.lectura_id,
              l.humedad_suelo_indice, l.temperatura_c, l.humedad_aire_pct,
              d.emoji AS dato_emoji, d.texto AS dato_texto,
              EXISTS (SELECT 1 FROM riego r WHERE r.carta_id = c.id) AS atendida
       FROM carta c
       JOIN lectura l ON l.id = c.lectura_id
       LEFT JOIN dato_curioso d ON d.id = c.dato_id
       WHERE l.maceta_id = ? ${tipo ? 'AND c.tipo = ?' : ''}
       ORDER BY c.fecha_hora DESC, c.id DESC LIMIT 100`,
      tipo ? [MACETA, tipo] : [MACETA]
    );
    const conteo = await q(
      `SELECT c.tipo, COUNT(*) AS n, SUM(c.leida = FALSE) AS sin_leer
       FROM carta c JOIN lectura l ON l.id = c.lectura_id
       WHERE l.maceta_id = ? GROUP BY c.tipo`,
      [MACETA]
    );
    res.json({ cartas: filas, conteo, umbrales: umbrales() });
  })
);

app.patch(
  '/cartas/:id/leida',
  ruta(async (req, res) => {
    await q('UPDATE carta SET leida = TRUE WHERE id = ?', [req.params.id]);
    res.json({ ok: true });
  })
);

app.post(
  '/cartas/leidas',
  ruta(async (req, res) => {
    const r = await q(
      `UPDATE carta c JOIN lectura l ON l.id = c.lectura_id
       SET c.leida = TRUE WHERE l.maceta_id = ? AND c.leida = FALSE`,
      [MACETA]
    );
    res.json({ ok: true, marcadas: r.affectedRows });
  })
);

// Botón "Darle un trago"
app.post(
  '/riegos/solicitud',
  ruta(async (req, res) => {
    await limpiarRiegosAtorados();

    // Si ya hay un riego en camino, no se pide otro
    const activo = await q(
      `SELECT * FROM riego WHERE maceta_id = ? AND estado IN ('pendiente', 'en_curso')
       ORDER BY id DESC LIMIT 1`,
      [MACETA]
    );
    if (activo.length) return res.json({ riego: activo[0], yaExistia: true });

    // Se liga a la carta de aviso que lo pidió (o a la más reciente sin atender)
    let cartaId = numero((req.body || {}).carta_id);
    if (!cartaId) {
      const c = await q(
        `SELECT c.id FROM carta c JOIN lectura l ON l.id = c.lectura_id
         WHERE l.maceta_id = ? AND c.tipo = 'aviso'
           AND c.fecha_hora > NOW() - INTERVAL 1 DAY
           AND NOT EXISTS (SELECT 1 FROM riego r WHERE r.carta_id = c.id)
         ORDER BY c.fecha_hora DESC LIMIT 1`,
        [MACETA]
      );
      cartaId = c.length ? c[0].id : null;
    }
    if (cartaId) await q('UPDATE carta SET leida = TRUE WHERE id = ?', [cartaId]);

    const r = await q(
      `INSERT INTO riego (maceta_id, carta_id, inicio, origen, estado)
       VALUES (?, ?, NOW(), 'carta', 'pendiente')`,
      [MACETA, cartaId]
    );
    const riego = await q('SELECT * FROM riego WHERE id = ?', [r.insertId]);
    console.log(`🙋 Alguien pidió un trago desde la página (riego ${r.insertId})`);
    res.json({ riego: riego[0], yaExistia: false });
  })
);

app.get(
  '/riegos',
  ruta(async (req, res) => {
    const riegos = await q(
      `SELECT id, carta_id, inicio, fin, origen, humedad_antes, humedad_despues, resultado,
              TIMESTAMPDIFF(SECOND, inicio, fin) AS duracion_s
       FROM riego WHERE maceta_id = ? AND estado = 'terminado'
       ORDER BY inicio DESC, id DESC LIMIT 500`,
      [MACETA]
    );
    const resumen = await q(
      `SELECT COUNT(*) AS total,
              COALESCE(SUM(origen = 'carta'), 0) AS por_carta,
              COALESCE(SUM(origen = 'automatico'), 0) AS automaticos,
              COALESCE(SUM(resultado = ?), 0) AS exitosos
       FROM riego WHERE maceta_id = ? AND estado = 'terminado' AND resultado <> ?`,
      [RESULTADOS.llego, MACETA, SIN_RESPUESTA]
    );
    res.json({ riegos, resumen: resumen[0] });
  })
);

app.get(
  '/riegos/ultimo',
  ruta(async (req, res) => {
    const r = await q(
      `SELECT * FROM riego WHERE maceta_id = ? AND estado = 'terminado'
       ORDER BY fin DESC, id DESC LIMIT 1`,
      [MACETA]
    );
    res.json(r[0] || null);
  })
);

app.get(
  '/riegos/:id',
  ruta(async (req, res) => {
    await limpiarRiegosAtorados();
    const r = await q('SELECT * FROM riego WHERE id = ? AND maceta_id = ?', [req.params.id, MACETA]);
    if (!r.length) return res.status(404).json({ error: 'No existe ese riego' });
    res.json(r[0]);
  })
);

// ---------- arranque ----------

function ipsDeLaRed() {
  return Object.values(os.networkInterfaces())
    .flat()
    .filter((i) => i && i.family === 'IPv4' && !i.internal)
    .map((i) => i.address);
}

async function iniciar() {
  try {
    await prepararBaseDeDatos();
  } catch (err) {
    console.error('\n❌ No me pude conectar a MySQL.');
    if (err.code === 'ER_ACCESS_DENIED_ERROR') {
      console.error('   La contraseña de config.js no es correcta.');
    } else if (err.code === 'ECONNREFUSED') {
      console.error('   MySQL no está corriendo. Revisa el servicio MySQL97 en Servicios de Windows.');
    } else if (err.code === 'ER_BAD_DB_ERROR') {
      console.error(`   No existe la base de datos "${config.db.database}". Créala en DBeaver.`);
    } else if (err.code === 'ER_NO_SUCH_TABLE') {
      console.error(`   Faltan tablas en "${config.db.database}". Corre el script sql/hortensin.sql en DBeaver.`);
    } else {
      console.error('  ', err.message);
    }
    process.exit(1);
  }

  app.listen(config.puerto, () => {
    console.log(`\n${PLANTA.emoji} ${PLANTA.nombre} está listo`);
    console.log(`   Página web:  http://localhost:${config.puerto}`);
    for (const ip of ipsDeLaRed()) {
      console.log(`   Para el ESP32 (misma red Wi-Fi):  http://${ip}:${config.puerto}`);
    }
    console.log('   Para detenerlo: Ctrl + C\n');
  });
}

iniciar();
