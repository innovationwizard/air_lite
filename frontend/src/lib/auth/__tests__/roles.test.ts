/**
 * RBAC role-matrix tests — the security regression net for the WorkOS + Aurora
 * RLS migration (D-AUTHZ). These pin down exactly which role may reach which
 * page, so the app-layer authorization behavior is provably preserved when auth
 * moves off Supabase. Includes the cross-privilege negative tests.
 */
import {
  isAuthorized,
  getDefaultPage,
  focusRoutes,
  isWithinFocus,
  PAGE_PERMISSIONS,
  ROLLOUT_FOCUS,
  CAN_VIEW_COMPRAS,
  CAN_VIEW_REABASTECIMIENTO,
  CAN_EDIT_REABASTECIMIENTO,
  CAN_VIEW_POC,
  CAN_EDIT_STATUS_PLAN,
  CAN_VIEW_GERENCIA,
  CAN_VIEW_COMPRAS_INTERNACIONALES,
  CAN_MANAGE_USERS,
  CAN_MODIFY_SETTINGS,
  CAN_MANAGE_SUPPLIER_GROUPS,
  CAN_VIEW_STATUS,
  CAN_EDIT_COMPRAS,
  CAN_EDIT_COMPRAS_INTERNACIONALES,
  CAN_RUN_BACKTEST,
  CAN_VIEW_OPERATIONAL,
  CAN_VIEW_FORECAST_COMERCIAL,
  CAN_CAPTURE_FORECAST,
  CAN_DESBLOQUEAR_FORECAST,
  CAN_VIEW_OA,
  CAN_VIEW_OPERACIONES,
  CAN_VIEW_ADMIN,
  CAN_MANAGE_REGLAS,
  CAN_VIEW_SYSTEM,
  type Role,
} from '@/lib/auth/roles';

const NON_SUPERUSER = [
  'admin', 'gerencia', 'compras', 'ventas',
  'compras_internacionales', 'financiero', 'testuser', 'operaciones',
];

describe('isAuthorized', () => {
  it('superuser is authorized for anything, even an empty allow-list', () => {
    expect(isAuthorized('superuser', [])).toBe(true);
    expect(isAuthorized('superuser', ['admin'])).toBe(true);
  });

  it('missing/empty role is never authorized', () => {
    expect(isAuthorized(null, ['admin'])).toBe(false);
    expect(isAuthorized(undefined, ['admin'])).toBe(false);
    expect(isAuthorized('', ['admin'])).toBe(false);
  });

  it('allows a role present in the list and denies one absent', () => {
    expect(isAuthorized('compras', CAN_VIEW_COMPRAS)).toBe(true);
    expect(isAuthorized('ventas', CAN_VIEW_COMPRAS)).toBe(false);
  });
});

describe('role-matrix invariants (guard against accidental privilege widening)', () => {
  it('CAN_VIEW_GERENCIA is exactly superuser/admin/gerencia/ceo/sales_manager', () => {
    // `ceo` y `sales_manager` se sumaron 2026-09-03 como clones deliberados de
    // `gerencia` (Luis Roberto Cerezo y Raquel López) — no es un ensanchamiento
    // accidental, así que el invariante se actualiza para incluirlos.
    expect([...CAN_VIEW_GERENCIA].sort())
      .toEqual(['admin', 'ceo', 'gerencia', 'sales_manager', 'superuser']);
  });

  it('CAN_MANAGE_USERS is exactly superuser/admin', () => {
    expect([...CAN_MANAGE_USERS].sort()).toEqual(['admin', 'superuser']);
  });

  it('CAN_MANAGE_SUPPLIER_GROUPS is exactly superuser/compras', () => {
    // Wilmer-only by design — narrower than CAN_VIEW_COMPRAS. If this ever
    // widens to admin/gerencia the way admin/usuarios did, this test is the
    // thing that should make that a deliberate edit, not a silent drift.
    expect([...CAN_MANAGE_SUPPLIER_GROUPS].sort()).toEqual(['compras', 'superuser']);
  });

  it('CAN_MODIFY_SETTINGS is superuser-only', () => {
    expect([...CAN_MODIFY_SETTINGS]).toEqual(['superuser']);
  });

  it('every page permission set admits superuser', () => {
    for (const roles of Object.values(PAGE_PERMISSIONS)) {
      expect(isAuthorized('superuser', roles)).toBe(true);
    }
  });
});

describe('cross-privilege negative tests (least privilege)', () => {
  it('compras_internacionales reaches its silo but not compras/gerencia/admin', () => {
    expect(isAuthorized('compras_internacionales', PAGE_PERMISSIONS['/compras-internacionales/reyma'])).toBe(true);
    expect(isAuthorized('compras_internacionales', PAGE_PERMISSIONS['/compras'])).toBe(false);
    expect(isAuthorized('compras_internacionales', PAGE_PERMISSIONS['/gerencia'])).toBe(false);
    expect(isAuthorized('compras_internacionales', PAGE_PERMISSIONS['/admin'])).toBe(false);
    expect(isAuthorized('ventas', PAGE_PERMISSIONS['/compras-internacionales/reyma'])).toBe(false);
    expect(isAuthorized('compras', PAGE_PERMISSIONS['/compras-internacionales/reyma'])).toBe(false);
  });

  it('compras cannot reach gerencia, admin, or superuser pages', () => {
    expect(isAuthorized('compras', PAGE_PERMISSIONS['/gerencia'])).toBe(false);
    expect(isAuthorized('compras', PAGE_PERMISSIONS['/admin'])).toBe(false);
    expect(isAuthorized('compras', PAGE_PERMISSIONS['/superuser'])).toBe(false);
  });

  it('only compras/superuser can manage supplier groups', () => {
    for (const rol of ['gerencia', 'admin', 'compras_internacionales', 'ventas']) {
      expect(isAuthorized(rol, CAN_MANAGE_SUPPLIER_GROUPS)).toBe(false);
    }
    expect(isAuthorized('compras', CAN_MANAGE_SUPPLIER_GROUPS)).toBe(true);
    expect(isAuthorized('superuser', CAN_MANAGE_SUPPLIER_GROUPS)).toBe(true);
  });

  it('only superuser can view the superuser dashboard', () => {
    for (const role of NON_SUPERUSER) {
      expect(isAuthorized(role, PAGE_PERMISSIONS['/superuser'])).toBe(false);
    }
    expect(isAuthorized('superuser', PAGE_PERMISSIONS['/superuser'])).toBe(true);
  });

  it('only superuser/admin can view admin pages', () => {
    expect(isAuthorized('admin', PAGE_PERMISSIONS['/admin'])).toBe(true);
    expect(isAuthorized('gerencia', PAGE_PERMISSIONS['/admin'])).toBe(false);
    expect(isAuthorized('operaciones', PAGE_PERMISSIONS['/admin'])).toBe(false);
  });
});

describe('getDefaultPage', () => {
  it('routes known roles to their landing pages', () => {
    expect(getDefaultPage('superuser')).toBe('/superuser');
    expect(getDefaultPage('operaciones')).toBe('/operaciones');
    // `gerencia` está confinada a /status desde 2026-09-01, así que su
    // aterrizaje POST-confinamiento se consulta pasando un foco vacío.
    expect(getDefaultPage('gerencia', {})).toBe('/gerencia/forecast');
    expect(getDefaultPage('gerencia')).toBe('/status');
    expect(getDefaultPage('admin')).toBe('/backtest');
  });

  it('rollout focus (TEMPORARY, 2026-08-11): compras/compras_internacionales land on the FIRST focus route', () => {
    expect(getDefaultPage('compras')).toBe('/compras/reabastecimiento');
    expect(getDefaultPage('compras_internacionales')).toBe('/compras-internacionales/reyma-vivo');
  });

  it('a multi-route focus still lands on the first entry, not the last', () => {
    // Regresión de la elección de diseño: la lista es "a qué puede llegar",
    // el aterrizaje sigue siendo UNO. Si esto se invierte, Alexis entra a
    // cargar facturas en vez de a su modelo.
    expect(getDefaultPage('compras_internacionales', { compras_internacionales: ['/a', '/b', '/c'] })).toBe('/a');
  });

  it('an empty focus list is treated as NOT confined', () => {
    // Vaciar la lista es como borrar la entrada — el camino post-rollout.
    expect(focusRoutes('compras_internacionales', { compras_internacionales: [] })).toBeUndefined();
    expect(getDefaultPage('compras_internacionales', { compras_internacionales: [] })).toBe('/compras-internacionales/reyma');
  });

  it('without the focus map, roles revert to their silo landing page', () => {
    // Este es el comportamiento que vuelve cuando se vacíe ROLLOUT_FOCUS: se
    // prueba inyectando {} para que el camino post-rollout no quede sin cubrir
    // (ni sin verificar) mientras dure el confinamiento temporal.
    expect(getDefaultPage('compras', {})).toBe('/compras');
    expect(getDefaultPage('compras_internacionales', {})).toBe('/compras-internacionales/reyma');
    expect(getDefaultPage('superuser', {})).toBe('/superuser');
  });
});

/**
 * A12 (2026-08-25) — el confinamiento de despliegue es POR ROL pero abarca
 * VARIAS páginas. Con una sola ruta por rol, `/compras-internacionales/facturas`
 * quedaba inalcanzable justamente para la persona para quien se construyó
 * (Alexis, rol `compras_internacionales`) y perfectamente visible para
 * superuser — un bug que sólo se ve probando con su rol. Estas pruebas son la red.
 */
describe('ROLLOUT_FOCUS — confinamiento de varias rutas', () => {
  /**
   * A4.26 (2026-09-01) — `carvajal-vivo` entra al confinamiento: es el SEGUNDO
   * modelo de Alexis, con las mismas reglas y otros números. Va después de
   * `reyma-vivo` porque el primer elemento es la página de aterrizaje y Reyma
   * sigue siendo el modelo validado.
   */
  it('compras_internacionales alcanza sus modelos en vivo Y la carga de facturas', () => {
    const rutas = focusRoutes('compras_internacionales');
    // A6.20 — los CUATRO modelos de Alexis, cada uno con su juego de reglas.
    expect(rutas).toEqual([
      '/compras-internacionales/reyma-vivo', '/compras-internacionales/carvajal-vivo',
      '/compras-internacionales/darnel-vivo', '/compras-internacionales/asia-vivo',
      '/compras-internacionales/facturas',
    ]);
    expect(isWithinFocus('/compras-internacionales/reyma-vivo', rutas!)).toBe(true);
    expect(isWithinFocus('/compras-internacionales/reyma-vivo/semana', rutas!)).toBe(true);
    expect(isWithinFocus('/compras-internacionales/facturas', rutas!)).toBe(true);
  });

  /**
   * `gerencia` se confinó a /status el 2026-09-01. Es el único rol cuyo foco
   * ES /status: las demás superficies que alcanzaba son demostraciones, no la
   * herramienta diaria, y lo que gerencia pide todos los días todavía no está
   * construido. Sustituye al caso especial `isGerenciaDemo` del Sidebar, que
   * ocultaba enlaces sin restringir rutas.
   */
  it('gerencia queda acotada a /status, que es también su aterrizaje', () => {
    expect(focusRoutes('gerencia')).toEqual(['/status', '/comercial/forecast']);
    expect(getDefaultPage('gerencia')).toBe('/status');
    const rutas = focusRoutes('gerencia')!;
    for (const fuera of ['/backtest', '/gerencia/gap-report', '/gerencia/validacion',
                         '/gerencia/forecast', '/compras', '/oa/excepciones']) {
      expect(isWithinFocus(fuera, rutas)).toBe(false);
    }
  });

  /**
   * Reversal (Jorge, 2026-09-03): `/status` used to be appended to every
   * confinement — "whoever uses it has a right to read it". It doesn't
   * anymore: the page is reserved for pm/gerencia/superuser, so it was
   * removed from every OTHER role's ROLLOUT_FOCUS list (see CAN_VIEW_STATUS).
   * `gerencia` keeps it — it's the one role this restriction still allows.
   */
  it('/status ya NO es alcanzable por los roles confinados que no sean gerencia', () => {
    for (const rol of ['compras', 'compras_internacionales', 'ceo', 'sales_manager']) {
      const rutas = focusRoutes(rol)!;
      expect(isWithinFocus('/status', rutas)).toBe(false);
      expect(rutas).not.toContain('/status');
    }
  });

  it('y NADA más — el confinamiento sigue cerrado', () => {
    const rutas = focusRoutes('compras_internacionales')!;
    for (const fuera of [
      '/compras-internacionales/reyma',        // el prefijo de reyma-vivo: NO debe pasar
      '/backtest',
      '/statusquo',                // hermano por prefijo de /status: NO pasa
      '/compras/reabastecimiento',
      '/gerencia/forecast',
      '/admin',
      '/superuser',
      '/',
    ]) {
      expect(isWithinFocus(fuera, rutas)).toBe(false);
    }
  });

  it('las sub-rutas de una página confinada viajan con ella', () => {
    const rutas = focusRoutes('compras_internacionales')!;
    expect(isWithinFocus('/compras-internacionales/facturas/historial', rutas)).toBe(true);
    // Pero un hermano con el mismo prefijo de texto NO es una sub-ruta.
    expect(isWithinFocus('/compras-internacionales/facturas-de-otro', rutas)).toBe(false);
  });

  it('compras sigue confinado a su página de trabajo, sin el estado', () => {
    expect(focusRoutes('compras')).toEqual([
      '/compras/reabastecimiento', '/compras/reabastecimiento/historial',
      '/compras/reabastecimiento/proveedores', '/comercial/forecast',
      '/configuracion/reglas',
    ]);
  });

  /**
   * `ventas` (2026-09-11, Jorge: "tiendas user should be able to access
   * forecast comercial ONLY"). The tiendas@ login was seeing the whole
   * Riesgos Empresariales group and could open /poc and /preocupaciones/*.
   * Both halves are pinned: the confinement (sidebar + middleware redirect)
   * AND the permission arrays, so lifting ROLLOUT_FOCUS later does not
   * silently reopen those pages.
   */
  it('ventas queda acotada al forecast comercial, y las páginas viejas ya no le abren', () => {
    expect(focusRoutes('ventas')).toEqual(['/comercial/forecast']);
    expect(getDefaultPage('ventas')).toBe('/comercial/forecast');
    const rutas = focusRoutes('ventas')!;
    for (const fuera of ['/preocupaciones/desabastecimiento', '/preocupaciones/capital-congelado',
                         '/poc/programacion', '/backtest', '/compras', '/status', '/']) {
      expect(isWithinFocus(fuera, rutas)).toBe(false);
    }
    // Even with the confinement lifted, the pages themselves stay closed.
    for (const ruta of ['/preocupaciones', '/backtest', '/poc']) {
      expect(isAuthorized('ventas', PAGE_PERMISSIONS[ruta])).toBe(false);
    }
    expect(isAuthorized('ventas', PAGE_PERMISSIONS['/comercial'])).toBe(true);
  });

  /**
   * Jorge, 2026-09-11: "Compras read only and Compras internacionales read
   * only. His dedicated page has not been built yet." Luis Roberto sees the
   * live pages of Wilmer and Alexis — the same ones THEY are confined to —
   * and keeps landing on the forecast until his own page exists. The loading
   * tools (proveedores, facturas) are not views, so they stay out.
   */
  it.each(['ceo', 'sales_manager'])('%s mira las páginas en vivo de compras y compras internacionales, y aterriza en el forecast', (rol) => {
    const rutas = focusRoutes(rol)!;
    expect(getDefaultPage(rol)).toBe('/comercial/forecast');
    for (const dentro of [
      '/compras/reabastecimiento', '/compras/reabastecimiento/historial',
      '/compras-internacionales/reyma-vivo', '/compras-internacionales/carvajal-vivo',
      '/compras-internacionales/darnel-vivo', '/compras-internacionales/asia-vivo',
    ]) {
      expect(rutas).toContain(dentro);
    }
    // Wilmer's and Alexis' own confinements are the reference: the ceo sees
    // nothing THEY don't, except the pages that exist only to write.
    const deWilmer = focusRoutes('compras')!;
    const deAlexis = focusRoutes('compras_internacionales')!;
    for (const ruta of rutas) {
      expect([...deWilmer, ...deAlexis]).toContain(ruta);
    }
    for (const fuera of [
      '/compras-internacionales/facturas',           // carga de PDFs — herramienta de Alexis
      '/compras-internacionales/reyma',              // la réplica xlsx, no el vivo
      '/status', '/backtest', '/gerencia/forecast', '/admin', '/',
    ]) {
      expect(isWithinFocus(fuera, rutas)).toBe(false);
    }
    // `proveedores` rides under the vivo prefix, so the confinement alone
    // does not stop it — the page's own gate (Wilmer-only) does, and the
    // sidebar never lists it for the ceo.
    expect(rutas).not.toContain('/compras/reabastecimiento/proveedores');
    expect(isAuthorized(rol, CAN_MANAGE_SUPPLIER_GROUPS)).toBe(false);
  });

  /**
   * "Read only" is a property of the WRITE lists, not of the confinement:
   * the ceo is in every CAN_VIEW_* of the two silos and in neither CAN_EDIT_*.
   * The API-side twin is migration 20260911000008 (route_permissions).
   */
  it.each(['ceo', 'sales_manager'])('%s ve pero no escribe en compras ni en compras internacionales', (rol) => {
    expect(isAuthorized(rol, CAN_VIEW_COMPRAS)).toBe(true);
    expect(isAuthorized(rol, CAN_VIEW_COMPRAS_INTERNACIONALES)).toBe(true);
    expect(isAuthorized(rol, CAN_EDIT_COMPRAS)).toBe(false);
    expect(isAuthorized(rol, CAN_EDIT_COMPRAS_INTERNACIONALES)).toBe(false);
    expect(isAuthorized(rol, CAN_MANAGE_SUPPLIER_GROUPS)).toBe(false);
    // The owners of each tool still write in it.
    expect(isAuthorized('compras', CAN_EDIT_COMPRAS)).toBe(true);
    expect(isAuthorized('compras_internacionales', CAN_EDIT_COMPRAS_INTERNACIONALES)).toBe(true);
    // And the edit lists never widen past the view lists.
    for (const r of CAN_EDIT_COMPRAS) expect(CAN_VIEW_COMPRAS).toContain(r);
    for (const r of CAN_EDIT_COMPRAS_INTERNACIONALES) expect(CAN_VIEW_COMPRAS_INTERNACIONALES).toContain(r);
  });

  /**
   * Jorge, 2026-09-11: "Give role sales_manager the exact same access and
   * permissions as role ceo." One deliberate exception survived — Raquel
   * unlocks a locked forecast (CAN_DESBLOQUEAR_FORECAST), Luis Roberto does
   * not ("keep the unlock"). This test enumerates EVERY role list, so a new
   * list that includes one and not the other fails here instead of drifting.
   */
  it('sales_manager es ceo en toda lista de roles, salvo el desbloqueo del forecast', () => {
    const listas: Record<string, Role[]> = {
      CAN_VIEW_COMPRAS, CAN_VIEW_REABASTECIMIENTO, CAN_EDIT_REABASTECIMIENTO,
      CAN_VIEW_POC, CAN_EDIT_STATUS_PLAN, CAN_VIEW_GERENCIA,
      CAN_VIEW_COMPRAS_INTERNACIONALES, CAN_MANAGE_USERS, CAN_MODIFY_SETTINGS,
      CAN_MANAGE_SUPPLIER_GROUPS, CAN_VIEW_STATUS, CAN_EDIT_COMPRAS,
      CAN_EDIT_COMPRAS_INTERNACIONALES, CAN_RUN_BACKTEST, CAN_VIEW_OPERATIONAL,
      CAN_VIEW_FORECAST_COMERCIAL, CAN_CAPTURE_FORECAST, CAN_VIEW_OA,
      CAN_VIEW_OPERACIONES, CAN_VIEW_ADMIN, CAN_MANAGE_REGLAS, CAN_VIEW_SYSTEM,
    };
    for (const [nombre, lista] of Object.entries(listas)) {
      expect({ lista: nombre, sm: lista.includes('sales_manager') })
        .toEqual({ lista: nombre, sm: lista.includes('ceo') });
    }
    expect(CAN_DESBLOQUEAR_FORECAST).toContain('sales_manager');
    expect(CAN_DESBLOQUEAR_FORECAST).not.toContain('ceo');
    expect(focusRoutes('sales_manager')).toEqual(focusRoutes('ceo'));
    for (const [ruta, roles] of Object.entries(PAGE_PERMISSIONS)) {
      expect({ ruta, sm: isAuthorized('sales_manager', roles) })
        .toEqual({ ruta, sm: isAuthorized('ceo', roles) });
    }
  });

  it('los roles sin entrada NO están confinados', () => {
    for (const rol of ['superuser', 'admin', 'operaciones']) {
      expect(focusRoutes(rol)).toBeUndefined();
    }
    expect(focusRoutes(null)).toBeUndefined();
    expect(focusRoutes(undefined)).toBeUndefined();
  });

  it('toda ruta confinada tiene permiso de página declarado', () => {
    // El confinamiento restringe; NO otorga. Si una ruta entra a ROLLOUT_FOCUS
    // sin fila en PAGE_PERMISSIONS, el rol la ve en el sidebar y choca contra
    // el gate — o peor, queda sin gate.
    for (const [rol, rutas] of Object.entries(ROLLOUT_FOCUS)) {
      for (const ruta of rutas ?? []) {
        const regla = Object.entries(PAGE_PERMISSIONS)
          .filter(([r]) => ruta === r || ruta.startsWith(`${r}/`))
          .sort((a, b) => b[0].length - a[0].length)[0];
        expect(regla).toBeDefined();
        expect(isAuthorized(rol, regla[1])).toBe(true);
      }
    }
  });

  it('la página de carga de facturas es del silo de compras internacionales', () => {
    expect(PAGE_PERMISSIONS['/compras-internacionales/facturas']).toBe(CAN_VIEW_COMPRAS_INTERNACIONALES);
    expect(isAuthorized('compras_internacionales', PAGE_PERMISSIONS['/compras-internacionales/facturas'])).toBe(true);
    expect(isAuthorized('gerencia', PAGE_PERMISSIONS['/compras-internacionales/facturas'])).toBe(true);
    expect(isAuthorized('admin', PAGE_PERMISSIONS['/compras-internacionales/facturas'])).toBe(true);
    expect(isAuthorized('superuser', PAGE_PERMISSIONS['/compras-internacionales/facturas'])).toBe(true);
    for (const rol of ['compras', 'ventas', 'financiero', 'testuser', 'operaciones']) {
      expect(isAuthorized(rol, PAGE_PERMISSIONS['/compras-internacionales/facturas'])).toBe(false);
    }
  });

  it('falls back to /backtest for roles without a specific landing page', () => {
    expect(getDefaultPage('ventas')).toBe('/comercial/forecast');
    expect(getDefaultPage('nonsense')).toBe('/backtest');
    expect(getDefaultPage('ventas', {})).toBe('/comercial/forecast');
  });
});

/**
 * Auditoría de RBAC del 2026-09-01. Dos agujeros y una asimetría que conviene
 * dejar fijada, porque el proyecto tiene DOS tablas de autorización que
 * funcionan al revés una de la otra.
 */
describe('RBAC — cobertura de PAGE_PERMISSIONS', () => {
  it('/poc está protegido: no lo abre cualquier sesión autenticada', () => {
    // Antes no tenía entrada, así que el middleware admitía cualquier rol y lo
    // único que dejaba fuera a los demás era que el enlace estuviera oculto.
    expect(PAGE_PERMISSIONS['/poc']).toBeDefined();
    expect(PAGE_PERMISSIONS['/poc']).toEqual(CAN_VIEW_POC);
  });

  it('cerrar el agujero de /poc no cambió el acceso que la interfaz ya daba', () => {
    for (const rol of ['admin', 'gerencia', 'compras', 'compras_internacionales', 'financiero', 'testuser']) {
      expect(isAuthorized(rol, CAN_VIEW_POC)).toBe(true);
    }
    // `operaciones` nunca vio esta página en ningún grupo del menú,
    // `project_manager` está acotado a /status, y `ventas` salió el
    // 2026-09-11 (sólo forecast comercial).
    expect(isAuthorized('operaciones', CAN_VIEW_POC)).toBe(false);
    expect(isAuthorized('project_manager', CAN_VIEW_POC)).toBe(false);
    expect(isAuthorized('ventas', CAN_VIEW_POC)).toBe(false);
    expect(isAuthorized('superuser', CAN_VIEW_POC)).toBe(true);
  });

  it('project_manager sólo alcanza /status, y no escribe el juicio', () => {
    expect(isAuthorized('project_manager', PAGE_PERMISSIONS['/status'])).toBe(true);
    for (const ruta of ['/compras', '/compras-internacionales/reyma-vivo', '/gerencia', '/admin', '/superuser', '/oa']) {
      expect(isAuthorized('project_manager', PAGE_PERMISSIONS[ruta])).toBe(false);
    }
    // Escribe el PLAN; el estado lo juzga el TSV versionado, no la interfaz.
    expect(isAuthorized('project_manager', CAN_EDIT_STATUS_PLAN)).toBe(true);
    for (const rol of ['compras', 'compras_internacionales', 'gerencia', 'admin', 'operaciones']) {
      expect(isAuthorized(rol, CAN_EDIT_STATUS_PLAN)).toBe(false);
    }
  });

  /**
   * Jorge, 2026-09-03: /status debe verse ONLY por pm, gerencia y superuser.
   * Antes cualquier rol operativo (compras incluido) lo leía vía
   * CAN_VIEW_OPERATIONAL — no era una concesión deliberada a esos roles.
   * `ceo` y `sales_manager` quedan fuera pese a ser clones de `gerencia`.
   */
  it('/status queda reservado a pm, gerencia y superuser', () => {
    expect(PAGE_PERMISSIONS['/status']).toBe(CAN_VIEW_STATUS);
    expect(CAN_VIEW_STATUS).toEqual(['superuser', 'gerencia', 'project_manager']);
    for (const rol of [
      'compras', 'ventas', 'compras_internacionales', 'financiero', 'testuser',
      'operaciones', 'admin', 'ceo', 'sales_manager',
    ]) {
      expect(isAuthorized(rol, PAGE_PERMISSIONS['/status'])).toBe(false);
    }
    expect(isAuthorized('superuser', PAGE_PERMISSIONS['/status'])).toBe(true);
  });

  it('toda página autenticada cae bajo alguna entrada, salvo las conocidas', () => {
    // Fija la asimetría: sin entrada = abierto a cualquier sesión. Si aparece
    // una página nueva sin permiso, esta prueba lo dice antes que un usuario.
    const cubierta = (p: string) =>
      Object.keys(PAGE_PERMISSIONS).some((k) => p === k || p.startsWith(`${k}/`));
    for (const p of ['/status', '/poc/programacion', '/oa/excepciones', '/compras/forecast',
                     '/compras-internacionales/facturas', '/superuser', '/admin/usuarios', '/gerencia/gap-report']) {
      expect(cubierta(p)).toBe(true);
    }
  });
});

/**
 * PAGE_PERMISSIONS se DECLARABA y no se aplicaba en ninguna parte (auditoría
 * 2026-09-01): las páginas son componentes de cliente sin guarda de servidor,
 * así que lo único que separaba a un rol no confinado de /admin/usuarios o
 * /superuser era que sus llamadas a la API respondieran 403. Estas pruebas
 * fijan la coincidencia POR PREFIJO MÁS ESPECÍFICO que ahora usa el middleware.
 */
describe('PAGE_PERMISSIONS — coincidencia por prefijo más específico', () => {
  const reglaPara = (ruta: string) =>
    Object.entries(PAGE_PERMISSIONS)
      .filter(([r]) => ruta === r || ruta.startsWith(`${r}/`))
      .sort((a, b) => b[0].length - a[0].length)[0];

  it('una sub-ruta hereda el permiso de su padre', () => {
    expect(reglaPara('/comercial/forecast')[0]).toBe('/comercial');
    expect(reglaPara('/oa/plan-maestro')[0]).toBe('/oa');
    expect(reglaPara('/poc/programacion')[0]).toBe('/poc');
  });

  it('gana la regla más específica, no la primera que coincide', () => {
    // '/compras-internacionales/facturas' es más específico que cualquier prefijo corto.
    expect(reglaPara('/compras-internacionales/facturas')[0]).toBe('/compras-internacionales/facturas');
  });

  it('las páginas sensibles quedan fuera del alcance de los roles operativos', () => {
    for (const rol of ['ventas', 'financiero', 'testuser', 'operaciones', 'project_manager']) {
      expect(isAuthorized(rol, reglaPara('/admin/usuarios')[1])).toBe(false);
      expect(isAuthorized(rol, reglaPara('/superuser')[1])).toBe(false);
    }
    expect(isAuthorized('superuser', reglaPara('/superuser')[1])).toBe(true);
    expect(isAuthorized('admin', reglaPara('/admin/usuarios')[1])).toBe(true);
  });

  it('ventas alcanza el forecast comercial y nada del silo de compras', () => {
    expect(isAuthorized('ventas', reglaPara('/comercial/forecast')[1])).toBe(true);
    expect(isAuthorized('ventas', reglaPara('/compras/reabastecimiento')[1])).toBe(false);
  });

  it('una página sin regla sigue abierta a cualquier sesión — comportamiento previo', () => {
    expect(reglaPara('/una-pagina-nueva-sin-permiso')).toBeUndefined();
  });
});
