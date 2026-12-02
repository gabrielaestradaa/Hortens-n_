// =====================================================
//  Código compartido por las 5 pantallas
//  (barra lateral, encabezado, llamadas a la API, formatos)
// =====================================================

const G = (() => {
  const PAGINAS = [
    { id: 'inicio', archivo: 'index.html', nombre: 'Inicio', icono: 'potted_plant' },
    { id: 'monitoreo', archivo: 'monitoreo.html', nombre: 'Monitoreo', icono: 'ecg_heart' },
    { id: 'riego', archivo: 'riego.html', nombre: 'Riego', icono: 'water_drop' },
    { id: 'historial', archivo: 'historial.html', nombre: 'Historial', icono: 'history' },
    { id: 'cartas', archivo: 'cartas.html', nombre: 'Cartas', icono: 'mail' },
  ];

  const ANIMOS = {
    feliz: {
      nombre: 'Feliz',
      emoji: PLANTA.emoji,
      titulo: `¡Feliz y radiante! ${PLANTA.emoji}`,
      texto: () => 'Mi tierra está húmeda y fresca. Tengo toda el agua que necesito.',
      chip: 'bg-secondary-container text-on-secondary-container',
      texto_color: 'text-secondary',
      barra: 'bg-secondary',
    },
    sed: {
      nombre: 'Con sed',
      emoji: '🍂',
      titulo: 'Tengo un poquito de sed 🍂',
      texto: (u) => `Mi tierra bajó de ${u.aviso}. Si me das un traguito, vuelvo a estar feliz.`,
      chip: 'bg-tertiary-fixed text-on-tertiary-fixed',
      texto_color: 'text-tertiary',
      barra: 'bg-tertiary-container',
    },
    critico: {
      nombre: 'Crítico',
      emoji: '🥀',
      titulo: '¡Estoy muy marchito! 🥀',
      texto: (u) =>
        `Mi tierra bajó de ${u.critico}. El ESP32 me va a servir agua solito para protegerme.`,
      chip: 'bg-error-container text-on-error-container',
      texto_color: 'text-error',
      barra: 'bg-error',
    },
  };

  const TIPOS_CARTA = {
    aviso: { nombre: 'Aviso de sed', emoji: '✉️', chip: 'bg-tertiary-fixed text-on-tertiary-fixed' },
    automatico: { nombre: 'Riego automático', emoji: '⚙️', chip: 'bg-error-container text-on-error-container' },
    resultado: { nombre: 'Resultado de riego', emoji: '💧', chip: 'bg-secondary-container text-on-secondary-container' },
  };

  const RESULTADOS = {
    '¡Ya me llegó!': { icono: 'check_circle', chip: 'bg-secondary-container text-on-secondary-container' },
    'Oí la bomba pero mi tierra sigue seca, revisa el depósito': {
      icono: 'warning',
      chip: 'bg-error-container text-on-error-container',
    },
    'Alguien se me adelantó': { icono: 'info', chip: 'bg-surface-container-high text-on-surface-variant' },
  };

  let estado = null;
  let estadoRecibidoEn = 0;
  let alActualizar = null;

  // ---------- utilidades ----------

  function esc(texto) {
    return String(texto ?? '').replace(
      /[&<>"']/g,
      (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]
    );
  }

  function num(valor, decimales = 0) {
    if (valor === null || valor === undefined || valor === '') return null;
    const n = Number(valor);
    if (!Number.isFinite(n)) return null;
    const f = 10 ** decimales;
    return Math.round(n * f) / f;
  }

  function mostrar(valor, decimales = 0) {
    const n = num(valor, decimales);
    return n === null ? '—' : n.toLocaleString('es-MX', { maximumFractionDigits: decimales });
  }

  function animoDe(h, u) {
    h = num(h, 1);
    if (h === null) return null;
    u = u || (estado && estado.umbrales) || { aviso: 35, critico: 20 };
    if (h < u.critico) return 'critico';
    if (h < u.aviso) return 'sed';
    return 'feliz';
  }

  function hace(segundos) {
    if (segundos === null || segundos === undefined) return '—';
    const s = Math.max(0, Math.round(segundos));
    if (s < 60) return `hace ${s} s`;
    if (s < 3600) return `hace ${Math.floor(s / 60)} min`;
    if (s < 86400) return `hace ${Math.floor(s / 3600)} h`;
    const d = Math.floor(s / 86400);
    return `hace ${d} ${d === 1 ? 'día' : 'días'}`;
  }

  function hora(iso) {
    if (!iso) return '—';
    return new Date(iso).toLocaleTimeString('es-MX', { hour: '2-digit', minute: '2-digit', hour12: false });
  }

  function fecha(iso) {
    if (!iso) return '—';
    const d = new Date(iso);
    const hoy = new Date();
    const ayer = new Date();
    ayer.setDate(hoy.getDate() - 1);
    const mismoDia = (a, b) => a.toDateString() === b.toDateString();
    if (mismoDia(d, hoy)) return `Hoy, ${hora(iso)}`;
    if (mismoDia(d, ayer)) return `Ayer, ${hora(iso)}`;
    const dia = d.toLocaleDateString('es-MX', { day: 'numeric', month: 'short' }).replace('.', '');
    return `${dia}, ${hora(iso)}`;
  }

  // La primera línea del mensaje es el título; el resto, el cuerpo
  function partirCarta(mensaje) {
    const texto = String(mensaje || '');
    const i = texto.indexOf('\n');
    if (i === -1) return { titulo: texto, cuerpo: '' };
    return { titulo: texto.slice(0, i), cuerpo: texto.slice(i + 1) };
  }

  async function api(ruta, opciones = {}) {
    const resp = await fetch(ruta, {
      method: opciones.method || 'GET',
      headers: { 'Content-Type': 'application/json' },
      body: opciones.body ? JSON.stringify(opciones.body) : undefined,
    });
    let datos = null;
    try {
      datos = await resp.json();
    } catch {
      /* sin cuerpo */
    }
    if (!resp.ok) throw new Error((datos && datos.error) || `Error ${resp.status}`);
    return datos;
  }

  // ---------- dibujos ----------

  // Hortensia con carita: cambia de color y de cara según el ánimo
  function plantaSVG(animo, clase = 'w-full h-full') {
    const a = animo || 'feliz';
    const c = {
      feliz: { base: '#a9c0f7', petalos: ['#6f8fe8', '#8ea8f3', '#a99cf0'], centro: '#f3f6ff', giro: 0, baja: 0 },
      sed: { base: '#c3cff0', petalos: ['#9fb0e2', '#b2c0ea', '#bcb3e6'], centro: '#f7f8fd', giro: -7, baja: 2 },
      critico: { base: '#cfc8d2', petalos: ['#b3a9b9', '#bfae9f', '#a99f8f'], centro: '#efebe6', giro: -16, baja: 8 },
    }[a];

    // Florecitas de 4 pétalos acomodadas en dos anillos alrededor de la cara
    const florecita = (x, y, s, i) => {
      const color = c.petalos[i % c.petalos.length];
      const d = s * 0.62;
      return `<g fill="${color}">
        <circle cx="${x - d}" cy="${y}" r="${s * 0.6}"/><circle cx="${x + d}" cy="${y}" r="${s * 0.6}"/>
        <circle cx="${x}" cy="${y - d}" r="${s * 0.6}"/><circle cx="${x}" cy="${y + d}" r="${s * 0.6}"/>
      </g><circle cx="${x}" cy="${y}" r="${s * 0.22}" fill="${c.centro}"/>`;
    };
    const anillo = (radio, cuantas, tam, desfase, inicio) =>
      Array.from({ length: cuantas }, (_, i) => {
        const ang = desfase + (i * 2 * Math.PI) / cuantas;
        return florecita(100 + radio * Math.cos(ang), 88 + radio * Math.sin(ang), tam, i + inicio);
      }).join('');
    const flores = anillo(49, 15, 9.5, 0, 0) + anillo(34, 11, 8.5, 0.26, 1);

    const ojos = {
      feliz: `<circle cx="86" cy="84" fill="#fff" r="7"/><circle cx="88" cy="82" fill="#1b2a6b" r="4"/><circle cx="89" cy="80" fill="#fff" r="1.5"/>
              <circle cx="114" cy="84" fill="#fff" r="7"/><circle cx="116" cy="82" fill="#1b2a6b" r="4"/><circle cx="117" cy="80" fill="#fff" r="1.5"/>`,
      sed: `<circle cx="86" cy="85" fill="#fff" r="6.5"/><circle cx="87" cy="87" fill="#1b2a6b" r="3.5"/><path d="M78 81 Q86 78 94 81" stroke="#5b6aa6" stroke-width="4" fill="none"/>
            <circle cx="114" cy="85" fill="#fff" r="6.5"/><circle cx="115" cy="87" fill="#1b2a6b" r="3.5"/><path d="M106 81 Q114 78 122 81" stroke="#5b6aa6" stroke-width="4" fill="none"/>`,
      critico: `<path d="M79 85 Q86 91 93 85" stroke="#4b4250" stroke-width="3.5" fill="none" stroke-linecap="round"/>
                <path d="M107 85 Q114 91 121 85" stroke="#4b4250" stroke-width="3.5" fill="none" stroke-linecap="round"/>`,
    }[a];
    const boca = {
      feliz: '<path d="M 89 99 Q 100 111 111 99" fill="none" stroke="#1b2a6b" stroke-linecap="round" stroke-width="4"/>',
      sed: '<path d="M 91 103 Q 95.5 99 100 103 Q 104.5 107 109 103" fill="none" stroke="#1b2a6b" stroke-linecap="round" stroke-width="3.5"/>',
      critico: '<path d="M 90 108 Q 100 97 110 108" fill="none" stroke="#4b4250" stroke-linecap="round" stroke-width="4"/>',
    }[a];
    const mejillas =
      a === 'critico'
        ? ''
        : `<ellipse cx="78" cy="97" fill="#ff9bb3" opacity="${a === 'feliz' ? 0.85 : 0.4}" rx="6.5" ry="4"/>
           <ellipse cx="122" cy="97" fill="#ff9bb3" opacity="${a === 'feliz' ? 0.85 : 0.4}" rx="6.5" ry="4"/>`;
    const gota =
      a === 'sed' ? '<path d="M134 62 Q141 74 134 80 Q127 74 134 62 Z" fill="#7cc7f2" stroke="#fff" stroke-width="1.5"/>' : '';
    const hojas = a === 'critico' ? '#7a8f6a' : '#3f8f5a';

    return `<svg class="${clase}" viewBox="0 0 200 200" role="img" aria-label="${esc(PLANTA.nombre)} ${esc(ANIMOS[a].nombre)}">
      <path d="M100 150 L100 120" stroke="#5c7d4a" stroke-width="6" stroke-linecap="round"/>
      <g transform="translate(0 ${c.baja - 6}) rotate(${c.giro} 100 136)">
        <circle cx="100" cy="88" r="58" fill="${c.base}"/>
        ${flores}
        <circle cx="100" cy="92" r="27" fill="${c.base}"/>
        ${ojos}${mejillas}${boca}${gota}
      </g>
      <path d="M100 148 C 70 152 44 136 38 118 C 62 112 90 124 100 148 Z" fill="${hojas}"/>
      <path d="M100 148 C 130 152 156 136 162 118 C 138 112 110 124 100 148 Z" fill="${hojas}"/>
      <path d="M100 148 C 78 140 58 128 46 120 M100 148 C 122 140 142 128 154 120" stroke="#2f6e44" stroke-width="1.5" fill="none" opacity="0.6"/>
      <path d="M 64 144 L 71 190 Q 72 194 76 194 L 124 194 Q 128 194 129 190 L 136 144 Z" fill="#006c4a"/>
      <path d="M 100 162 Q 108 152 114 162 Q 108 168 100 162 Z" fill="#85f8c4"/>
    </svg>`;
  }

  function logoSVG(clase = 'w-8 h-8') {
    const puntos = Array.from({ length: 10 }, (_, i) => {
      const ang = (i * 2 * Math.PI) / 10;
      const color = ['#6f8fe8', '#8ea8f3', '#a99cf0'][i % 3];
      return `<circle cx="${50 + 30 * Math.cos(ang)}" cy="${48 + 30 * Math.sin(ang)}" r="9" fill="${color}"/>`;
    }).join('');
    return `<svg class="${clase}" viewBox="0 0 100 100" aria-hidden="true">
      <circle cx="50" cy="48" r="38" fill="#a9c0f7"/>${puntos}
      <circle cx="50" cy="50" r="18" fill="#a9c0f7"/>
      <circle cx="43" cy="46" fill="#1b2a6b" r="3"/><circle cx="57" cy="46" fill="#1b2a6b" r="3"/>
      <path d="M 44 54 Q 50 60 56 54" fill="none" stroke="#1b2a6b" stroke-linecap="round" stroke-width="2.5"/>
    </svg>`;
  }

  // ---------- marco (barra lateral + encabezado) ----------

  function dibujarMarco(pagina) {
    const links = (movil) =>
      PAGINAS.map((p) => {
        const activa = p.id === pagina;
        const insignia =
          p.id === 'cartas'
            ? `<span data-insignia-cartas class="hidden px-2 py-0.5 rounded-full bg-primary-container text-on-primary-container font-label-sm text-label-sm font-bold"></span>`
            : '';
        if (movil) {
          return `<a href="${p.archivo}" class="flex items-center gap-1.5 px-3 py-2 rounded-full whitespace-nowrap ${
            activa ? 'bg-secondary-container text-on-secondary-container font-bold' : 'text-on-surface-variant'
          }"><span class="material-symbols-outlined text-lg">${p.icono}</span><span class="text-body-sm">${p.nombre}</span>${insignia}</a>`;
        }
        return `<a href="${p.archivo}" ${activa ? 'aria-current="page"' : ''}
          class="flex items-center justify-between px-space-md py-3 rounded-full transition-all ${
            activa
              ? 'bg-secondary-container text-on-secondary-container'
              : 'text-on-surface-variant hover:bg-surface-container hover:text-on-surface'
          }">
          <div class="flex items-center gap-space-sm">
            <span class="material-symbols-outlined text-xl" ${activa ? `style="font-variation-settings:'FILL' 1"` : ''}>${p.icono}</span>
            <span class="font-body-md text-body-md ${activa ? 'font-bold' : ''}">${p.nombre}</span>
          </div>${insignia}</a>`;
      }).join('');

    const marco = document.getElementById('marco');
    marco.innerHTML = `
      <aside class="fixed left-0 top-0 h-screen w-72 bg-surface-container-lowest z-50 hidden lg:flex flex-col justify-between shadow-[0_1px_12px_rgba(0,108,74,0.06)]">
        <div class="flex flex-col">
          <a href="index.html" class="p-space-lg flex items-center gap-space-sm">
            <div class="w-10 h-10 rounded-full bg-primary-container/20 flex items-center justify-center shrink-0">${logoSVG()}</div>
            <div class="flex flex-col">
              <span class="font-headline-sm text-headline-sm text-on-surface tracking-tight leading-tight">${esc(PLANTA.nombre)}</span>
              <span class="font-body-sm text-body-sm text-on-surface-variant">Maceta Inteligente</span>
            </div>
          </a>
          <div class="px-space-lg pb-space-md">
            <div data-pildora-conexion class="inline-flex items-center gap-space-xs px-3 py-1.5 rounded-full bg-surface-container text-on-surface-variant font-body-sm text-body-sm font-semibold">
              <span class="w-2.5 h-2.5 rounded-full bg-outline"></span><span>Conectando…</span>
            </div>
          </div>
          <nav class="flex flex-col gap-1 px-space-md mt-space-xs">${links(false)}</nav>
        </div>
        <div class="p-space-lg flex flex-col gap-2 border-t border-surface-container">
          <div class="flex items-center gap-2 text-on-surface-variant font-body-sm text-body-sm">
            <span class="material-symbols-outlined text-base text-secondary">schedule</span>
            <span>Última lectura: <strong data-ultima-lectura>—</strong></span>
          </div>
          <span class="font-label-sm text-label-sm text-on-surface-variant/80">El ESP32 mide cada minuto</span>
        </div>
      </aside>

      <header class="fixed top-0 left-0 lg:left-72 right-0 h-16 bg-surface/85 backdrop-blur-xl z-40 px-space-md lg:px-space-xl flex items-center justify-between gap-space-sm shadow-[0_1px_8px_rgba(0,108,74,0.04)]">
        <div class="flex items-center gap-space-sm min-w-0">
          <a href="index.html" class="lg:hidden shrink-0">${logoSVG('w-9 h-9')}</a>
          <div data-chip-humedad class="flex items-center gap-2 px-3 py-1.5 rounded-full bg-surface-container text-on-surface font-body-sm text-body-sm whitespace-nowrap">
            <span class="material-symbols-outlined text-base text-secondary">water_drop</span>
            <span>Humedad del suelo: <strong>—</strong></span>
          </div>
        </div>
        <div class="flex items-center gap-space-md">
          <div class="hidden md:flex items-center gap-1.5 text-on-surface-variant font-body-sm text-body-sm">
            <span class="material-symbols-outlined text-base text-secondary">schedule</span>
            <span>Última lectura: <strong data-ultima-lectura>—</strong></span>
          </div>
          <button data-boton-trago class="flex items-center gap-1.5 px-4 py-2 rounded-full bg-primary-container text-on-primary-container font-headline-sm text-body-md shadow-sm hover:brightness-105 active:scale-95 transition-all whitespace-nowrap">
            <span class="material-symbols-outlined text-lg">water_drop</span><span>Darle un trago</span>
          </button>
        </div>
      </header>

      <nav class="lg:hidden fixed top-16 left-0 right-0 z-40 bg-surface-container-lowest/95 backdrop-blur flex gap-1 px-space-sm py-2 overflow-x-auto shadow-sm">${links(true)}</nav>

      <div data-aviso-servidor class="hidden fixed top-28 lg:top-20 left-1/2 -translate-x-1/2 z-50 px-4 py-2 rounded-full bg-error-container text-on-error-container font-body-sm text-body-sm font-semibold shadow-md">
        No hay conexión con el servidor. ¿Está corriendo <code>npm start</code>?
      </div>

      <div data-toast class="hidden fixed bottom-6 right-6 left-6 sm:left-auto max-w-md bg-inverse-surface text-inverse-on-surface px-space-md py-3 rounded-DEFAULT shadow-xl z-50 flex items-center gap-space-sm">
        <span data-toast-icono class="material-symbols-outlined text-secondary-fixed text-xl">water_drop</span>
        <span data-toast-texto class="font-body-md text-body-md"></span>
      </div>`;

    document.querySelectorAll('[data-boton-trago]').forEach((b) => b.addEventListener('click', () => pedirTrago()));
  }

  function actualizarMarco() {
    const e = estado;
    const pildora = document.querySelector('[data-pildora-conexion]');
    const sinLeer = e ? e.cartasSinLeer : 0;

    if (pildora) {
      let clase = 'bg-surface-container text-on-surface-variant';
      let punto = 'bg-outline';
      let texto = 'Esperando al ESP32';
      if (e && e.conectado) {
        clase = 'bg-secondary-container text-on-secondary-container';
        punto = 'bg-secondary animate-pulse';
        texto = 'ESP32 conectado';
      } else if (e && e.lectura) {
        clase = 'bg-error-container text-on-error-container';
        punto = 'bg-error';
        texto = 'ESP32 sin señal';
      }
      pildora.className = `inline-flex items-center gap-space-xs px-3 py-1.5 rounded-full font-body-sm text-body-sm font-semibold ${clase}`;
      pildora.innerHTML = `<span class="w-2.5 h-2.5 rounded-full ${punto}"></span><span>${texto}</span>`;
    }

    document.querySelectorAll('[data-insignia-cartas]').forEach((s) => {
      s.textContent = sinLeer;
      s.classList.toggle('hidden', !sinLeer);
    });

    const chip = document.querySelector('[data-chip-humedad]');
    if (chip) {
      const h = e && e.lectura ? num(e.lectura.humedad_suelo_indice, 1) : null;
      const animo = e ? e.animo : null;
      chip.className = `flex items-center gap-2 px-3 py-1.5 rounded-full font-body-sm text-body-sm whitespace-nowrap ${
        animo ? ANIMOS[animo].chip : 'bg-surface-container text-on-surface'
      }`;
      chip.innerHTML = `<span>${animo ? ANIMOS[animo].emoji : '💧'}</span><span><span class="hidden sm:inline">Humedad del suelo: </span><strong>${
        h === null ? '—' : `${mostrar(h)} / 100`
      }</strong></span>`;
    }
    actualizarRelojes();
  }

  function segundosDesdeLectura() {
    if (!estado || !estado.lectura) return null;
    return estado.lectura.segundos + (Date.now() - estadoRecibidoEn) / 1000;
  }

  function actualizarRelojes() {
    const s = segundosDesdeLectura();
    document.querySelectorAll('[data-ultima-lectura]').forEach((el) => {
      el.textContent = s === null ? 'sin lecturas' : hace(s);
    });
  }

  async function refrescarEstado() {
    const aviso = document.querySelector('[data-aviso-servidor]');
    try {
      estado = await api('/estado');
      estadoRecibidoEn = Date.now();
      if (aviso) aviso.classList.add('hidden');
      actualizarMarco();
      if (alActualizar) alActualizar(estado);
    } catch (err) {
      console.error(err);
      if (aviso) aviso.classList.remove('hidden');
    }
    return estado;
  }

  // ---------- acciones ----------

  let toastTimer = null;
  function toast(texto, tipo = 'info') {
    const t = document.querySelector('[data-toast]');
    if (!t) return alert(texto);
    t.querySelector('[data-toast-texto]').textContent = texto;
    const icono = t.querySelector('[data-toast-icono]');
    icono.textContent = { info: 'water_drop', ok: 'check_circle', error: 'error' }[tipo] || 'info';
    icono.className = `material-symbols-outlined text-xl ${tipo === 'error' ? 'text-error-container' : 'text-secondary-fixed'}`;
    t.classList.remove('hidden');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => t.classList.add('hidden'), 4500);
  }

  async function pedirTrago(cartaId) {
    try {
      const r = await api('/riegos/solicitud', { method: 'POST', body: cartaId ? { carta_id: cartaId } : {} });
      if (document.body.dataset.pagina === 'riego') {
        window.dispatchEvent(new CustomEvent('riego-pedido', { detail: r }));
      } else {
        location.href = 'riego.html';
      }
    } catch (err) {
      toast(`No se pudo pedir el trago: ${err.message}`, 'error');
    }
  }

  // Cada página llama a G.montar('nombre', funcion) al cargar
  function ponerNombre() {
    document.querySelectorAll('[data-nombre]').forEach((el) => (el.textContent = PLANTA.nombre));
    document.querySelectorAll('[data-especie]').forEach((el) => (el.textContent = PLANTA.especie));
    document.querySelectorAll('[data-emoji]').forEach((el) => (el.textContent = PLANTA.emoji));
    const titulo = PAGINAS.find((p) => p.id === document.body.dataset.pagina);
    document.title = `${PLANTA.nombre} · ${titulo ? titulo.nombre : ''}`;
    const icono = document.querySelector('link[rel="icon"]');
    if (icono) {
      icono.href = `data:image/svg+xml,<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 100 100'><text y='.9em' font-size='90'>${PLANTA.emoji}</text></svg>`;
    }
  }

  function montar(pagina, callback) {
    document.body.dataset.pagina = pagina;
    ponerNombre();
    alActualizar = callback || null;
    dibujarMarco(pagina);
    refrescarEstado();
    setInterval(refrescarEstado, 15000);
    setInterval(actualizarRelojes, 5000);
  }

  return {
    ANIMOS,
    TIPOS_CARTA,
    RESULTADOS,
    api,
    esc,
    num,
    mostrar,
    animoDe,
    hace,
    hora,
    fecha,
    partirCarta,
    PLANTA,
    plantaSVG,
    logoSVG,
    toast,
    pedirTrago,
    montar,
    refrescarEstado,
    get estado() {
      return estado;
    },
  };
})();
