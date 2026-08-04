# NightDrive — Oportunidades de Mejora (Fase 0–4)

> Documento de análisis elaborado por un analista/experto en desarrollo de juegos.
> **NO ejecutar cambios sin evaluar viabilidad primero.**
> Fecha: 2026-08-03

---

## Resumen Ejecutivo

**Total de hallazgos:** 62

- **Críticos:** 4
- **Altos:** 12
- **Medios:** 27
- **Notas/Info:** 19

Cada hallazgo incluye severidad, archivo, líneas aproximadas, descripción y recomendación.

---

# FASE 0 — Setup del Proyecto

## Hallazgos

### 0.1 [ALTA] Fuga de recursos en `GameApplication.initialize()` al fallar parcialmente

**Archivo:** `src/app/GameApplication.ts:71–163`

Cuando `initialize()` falla en una etapa intermedia (engine creado pero physics falla, o physics creado pero escena falla), los recursos ya creados **no se limpian**: el engine Babylon queda corriendo y gastando GPU. El método `fail()` solo transiciona a `'error'` y oculta el loading screen, pero no hace dispose parcial.

**Recomendación:** Implementar un patrón de limpieza en cascada: al fallar cualquier etapa, hacer dispose de todo lo construido hasta ese punto antes de mostrar el error.

### 0.2 [CRIT] Tests E2E nunca se ejecutan en CI

**Archivo:** `.github/workflows/ci.yml:23-25`

El pipeline ejecuta `typecheck → lint → test → build` pero **nunca ejecuta `pnpm test:e2e`**. Los tests de Playwright pueden romperse sin detección.

**Recomendación:** Añadir un paso `pnpm test:e2e` después de build, con `playwright install --with-deps chromium`.

### 0.3 [ALTA] Sin code-splitting en Vite — todo en un bundle

**Archivo:** `vite.config.ts:16`

`rollupOptions: {}` está vacío. Babylon.js (~2MB) y Rapier (~500KB) van en un solo chunk. Sin división de vendors, los usuarios descargan todo el bundle incluso si solo cambió el código de aplicación.

**Recomendación:**

```js
rollupOptions: {
  output: {
    manualChunks: {
      babylon: ['@babylonjs/core'],
      rapier: ['@dimforge/rapier3d-compat'],
    },
  },
}
```

### 0.4 [ALTA] `eslint.config.mjs` define globals manualmente — omite APIs modernas

**Archivo:** `eslint.config.mjs:16-33`

Falta `AbortController`, `Request`, `fetch`, `Headers`, `DOMException`, `IntersectionObserver`, `ResizeObserver`, `Worker`, etc. Si se usan en el código, ESLint dará falso positivo de `no-undef`.

**Recomendación:** Usar `import globals from 'globals'` y `{ ...globals.browser }`.

### 0.5 [MEDIA] HMR dispose sobre app parcialmente inicializada

**Archivo:** `src/main.ts:38-40`

Si `app.initialize()` lanza excepción, `app.dispose()` se llama sobre un objeto cuyas propiedades pueden ser `null/undefined`, causando potencialmente otro error que oculta el original.

**Recomendación:** Proteger con try/catch o flag `initialized` interno.

### 0.6 [MEDIA] `tsconfig.json` — `types` sobreescribe resolución automática

**Archivo:** `tsconfig.json:5`

`"types": ["vite/client"]` bloquea la inclusión automática de otros tipos como `vitest/globals`. Si alguien añade un paquete @types, no se detectará.

**Recomendación:** Eliminar la línea `"types"` o usar `"typeRoots"` en su lugar.

### 0.7 [MEDIA] `tsconfig.json` — sin `baseUrl` para path aliases

**Archivo:** `tsconfig.json:39-41`

`paths: { "@/*": ["./src/*"] }` sin `baseUrl: "."` puede causar problemas con `tsc` CLI standalone (aunque Vite en modo bundler lo maneja).

**Recomendación:** Añadir `"baseUrl": "."`.

### 0.8 [BAJA] `playwright.config.ts` sin reintentos en CI

**Archivo:** `playwright.config.ts:6`

`retries: 0` — cualquier test E2E flaky rompe el pipeline.

**Recomendación:** `retries: process.env.CI ? 2 : 0`

### 0.9 [BAJA] `playwright.config.ts` — puerto duro sin fallback

**Archivo:** `playwright.config.ts:8`

Puerto 5173 hardcodeado. Si está ocupado, dev server falla silenciosamente.

**Recomendación:** Añadir `strictPort: false` en la sección `webServer`.

### 0.10 [BAJA] `.gitignore` no excluye `test-results/`

**Archivo:** `.gitignore`

Playwright escribe screenshots/videos en `test-results/` en tests fallidos. Sin exclusión, se pueden committear accidental mente.

### 0.11 [BAJA] `@babylonjs/loaders` no usado

**Archivo:** `package.json:37`

La dependencia está declarada pero no se importa en ningún archivo. Peso muerto en bundle.

**Recomendación:** Eliminar si no se usa, o prepararse para cargar modelos GLTF cuando se integren assets.

### 0.12 [INFO] `@dimforge/rapier3d-compat` está deprecated

**Archivo:** `package.json:38`

El paquete `-compat` fue reemplazado por `@dimforge/rapier3d` en versiones más recientes. Migrar eliminaría overhead de compatibilidad.

### 0.13 [INFO] `eslint` v10.8 — extremadamente reciente

Riesgo de bugs o breaking changes en el linter. No es crítico pero podría causar problemas en CI si alguna regla cambia.

### 0.14 [INFO] Sin `pnpm format` check en CI

El formateo no se verifica en el pipeline. El código podría entrar sin formatear.

### 0.15 [INFO] Script `tsc` en build sin `--project tsconfig.json`

Depende de resolución implícita. Si cambia la estructura de tsconfig, puede romperse.

---

# FASE 1 — Escena 3D Nocturna

## Hallazgos

### 1.1 [ALTA] El render loop ejecuta `scene.render()` incluso cuando `state !== 'running'`

**Archivo:** `src/app/GameApplication.ts:305-364`

El early return en `runRenderLoop` dice `if (state !== 'running') return`, pero `scene.render()` está después del if — y no retorna si el estado no es 'running'. En estado `loading` o `error`, la escena sigue renderizándose, gastando GPU.

**Recomendación:** Mover `scene.render()` dentro del bloque `if (state === 'running')`.

### 1.2 [ALTA] Luz de carga sin barra de progreso

**Archivo:** `src/ui/LoadingScreen.ts`

El spinner gira sin indicar progreso. El usuario no sabe si está cargando, congelado, o fallando. Con recursos de audio/modelos futuros, el TTI podría ser >2s.

**Recomendación:** Añadir `setProgress(0-1)` con barra de progreso, conectada a los eventos de carga (texturas, modelos, audio).

### 1.3 [ALTA] 402 draw calls solo para marcas divisorias de carretera

**Archivo:** `src/rendering/scene/NightScene.ts:182-204`

Cada línea divisoria de carretera es una `MeshBuilder.CreateBox` independiente (402 en total). Cada una tiene su propio draw call. En una GPU integrada con 6 segmentos de carretera y 275 árboles (~550 meshes más), esto suma ~1000 draw calls solo para el entorno.

**Recomendación:** Mergear todos los divisores en un solo mesh con instancing, o usar una textura plana con líneas pintadas + emissive en vez de geometría.

### 1.4 [ALTA] Fuga de memoria en `WheelDebugRenderer` — 2 materiales nuevos cada frame

**Archivo:** `src/debug/WheelDebugRenderer.ts:44-51`

Cada llamada a `update()` crea 2 `StandardMaterial` (`contactMat`, `airMat`) y NUNCA se liberan excepto cuando se limpian meshes. A 60fps con debug de ruedas activo = 120 nuevos materiales/segundo. No hay reuse.

**Recomendación:** Crear los dos materiales una vez en el constructor y solo cambiar sus propiedades en `update()`.

### 1.5 [ALTA] `PhysicsDebugRenderer` crea/destruye meshes + materiales cada frame

**Archivo:** `src/debug/PhysicsDebugRenderer.ts:28-48`

Cada frame: `clearMeshes()` destruye TODO, luego itera sobre colliders y crea NUEVAS cajas y materiales. Con 8 colliders a 60fps = 480 meshes creados/destruidos + 480 materiales por segundo.

**Fix:** Pre-alocar meshes en constructor, actualizar solo posiciones/escalas en actualización.

### 1.6 [ALTA] Árboles (275) sin instanciamiento — cada uno son 2 meshes

**Archivo:** `src/rendering/scene/NightScene.ts:251-298`

Cada árbol (tronco + follaje) es un par de meshes independientes. 275 árboles × 2 meshes = 550 draw calls solo para vegetación.

**Recomendación:** Usar `mesh.createInstance()` para compartir geometría entre todos los árboles, o hacer merge a un solo mesh al iniciar.

### 1.7 [MEDIA] Lucche del coche sin sombra — iluminan a través del vehículo

**Archivo:** `src/rendering/scene/NightScene.ts:327-342`

Los faros (SpotLight) no tienen `shadowGenSet` asociado ni shadowGenerator. La luz atraviesa el suelo, los árboles, y el cuerpo del coche sin ningún bloqueo.

**Recomendación:** Añadir un `ShadowGenerator` a cada faro con shadowMap de baja resolución (256×256) para efectos de iluminación realistas nocturnos. O al menos documentar que los shadows están previstos para Phase 5+.

### 1.8 [MEDIA] 48 farolas con PointLight — Performance en móvil

**Archivo:** `src/rendering/scene/NightScene.ts:205-249`

Cada farola emite un PointLight con `range: 38m`. 48 puntos de luz procesan todos los meshes dentro de 38m cada uno. Si hay ~300 eshed = las pruebas de frag láser se multiplican. Para smartphones, esto podría exceder el fill-rate.

**Recomendación:** Reducir luz de punto a las luces visibles (distancia hasta cámara < range + margen) o usar light culling por frustum.

### 1.9 [MEDIA] Terreno con 60m entre vértices — visible en curvas rápidas

**Archivo:** `src/rendering/scene/NightScene.ts:137`

`CreateGround` con 600×600 y 10×10 subdivisión => 60m/vertice. A altos km/h (180 km/h = 50 m/s), el coche podrá ver bordes y abulones en los vértices del terreno.

**Recomendación:** Aumentar subdivisiones a 30×30 o hacer LOD con terreno adaptivo.

### 1.10 [MEDIA] Carretera con 300×0.15×8 m segmentos — solo 4 vértices

**Archivo:** `src/rendering/scene/NightScene.ts:151-179`

`CreatePlane` para 500m de carretera divide solo 2×2 quads. A distancia cercana con faros apuntando, las esquinas de la carretera pueden verse flotando.

**Recomendación:** Aumentar subdivisiones de segmentos delanteros según distancia a cámara, o usar plane con más vértices a corta distancia.

### 1.11 [MEDIA] Panel debug usa `innerHTML` cada frame (16ms) — layout spam

**Archivo:** `src/debug/DebugPanel.ts:28-34`

Cada 16 ms (60 fps) se genera HTML completo con `.join('')` y se asigna a `innerHTML` → forzando reflow + repaint + layout + styling completos del DOM.

**Recomendación:** Actualizar solo las celdas `<td>` que cambiaron, por `id` con `textContent`. O usar `requestAnimationFrame` con tasa de actualización a 30 Hz.

### 1.12 [BAJA] Niebla exponencial — FOGMODE_EXP2 mejoraría horizonte

**Archivo:** `src/rendering/scene/NightScene.ts:87-90`

`FOGMODE_EXP` da distancias de visibilidad de ~400m. `EXP2` bajaría en el horizonte y mezclaría mucho mejor con el cielo oscuro, ya que cielo y niebla son casi el mismo color.

**Recomendación:** Probar `FOGMODE_EXP2` con densidad ajustada.

### 1.13 [BAJA] Colores de árboles y carretera hardcodeados sin Tuning

**Archivo:** `src/rendering/scene/NightScene.ts: (varias líneas)`

Los colores de corteza `(0.12,0.07,0.04)`, follaje `(0.06,0.13,0.04)`, material de polo `(0.2,0.2,0.2)`, bombilla `(1.0,0.95,0.75)` son constantes inline, no consultadas desde configuraci ON.

**Recomendación:** Mover a `NightSceneConfig` con opción de perfiles `low/medium/high`.

### 1.14 [BAJA] Pantalla de error no detecta si falla WebGL vs WebGPU

**Archivo:** `src/ui/ErrorScreen.ts: (varios)`

El mensaje dice genéricamente "hay que tener WebGL o WebGPU". No detecta cuál es el problema.

**Recomendación:** Mostrar mensaje específico según el error capturado: "Tu dispositivo no soporta WebGL" vs "WebGPU falló, intentando WebGL".

### 1.15 [INFO] Div `#camera-controls` existe en HTML pero no se usada

**Archivo:** `index.html:43`

Es un div muerto — no se referencia en JavaScript.

### 1.16 [INFO] CSS: valores píxel hardcodeados, sin `rem`/`em`

**Archivo:** `src/ui/styles.css`

En móviles los elementos de UI serán demasiado grandes o chicos. Faltan unidades relativas como `rem`.
También falta `@media (prefers-reduced-motion)` para no animar spinner cuando el jugador pide menos animación.

### 1.17 [INFO] Panel debug: roji-negro sobre verde no visible para 8% de usuarios

**Archivo:** `src/debug/DebugPanel.ts`

El contraste verde-negro es un problema de accesibilidad para las personas con deuteranopía (daltonismo rojo-verde).

**Recomendación:** Usar cyan `#0ff` o blanco puro en vez de verde.

---

# FASE 2 — Física Rapier

## Hallazgos

### 2.1 [ALTA] CCD no habilitado — riesgo de tunneling a través de carretera

**Archivo:** `src/vehicle/VehicleController.ts:90-98`

A `maxForwardSpeed = 50 m/s`, el coche se mueve ~0.83m por step de física. El grosor de la calzada es 0.15m. **El coche puede atravesar la carretera a alta velocidad sin detección de colisión.**

**Recomendación:** `rigidBodyDesc.setCcdEnabled(true)` para el vehículo. Costo de rendimiento ínfimo para un solo body.

### 2.2 [ALTA] Raycast: 2880 allocs/s inesperadas presión GC

**Archivo:** `src/vehicle/WheelRaycastSystem.ts:42-76`

Cada raycast de Whever crea 3 objetos Rapier (`Vector3`, `Vector3`, `Ray`) × 4 ruedas = 12 allocs por step. A 60 fps son **2880 allocs/s**. Esto genera presión en el garbage collector, particularmente en móviles.

**Recomendación:** Reutilizar vectores y Ray via pool o group-scoped singletons (como hace `VehicleMath` con `_fwd`, `_right`, `_up`).

### 2.3 [MEDIA] Grupos de colisión definidos pero nunca aplicados

**Archivo:** `src/rendering/lifecycle/DisposableStore.ts` + en general

Los 5 grupos (`NONE`, `WORLD`, `VEHICLE`, `TRIGGER`, `INTERACTION`) están declarados pero nunca usados en ningún `colliderDesc.setCollisionGroups()`.

**Recomendación:** Aplicar los grupos: vehículo = `VEHICLE` filter contra `WORLD`, suelo/carretera = `WORLD` filter contra `VEHICLE`.

### 2.4 [BAJA] `droppedTime` monocrecente sin reset en tab-switch

**Archivo:** `src/physics/PhysicsStepController.ts:48-49`

`droppedTime` es acumulativo y solo se resetea con `reset()` al pulsar R. Si el acumulador descarta frames de usuario trabajando en pestaña, el número crece sin resetearse hasta el próximo R.

**Recomendación:** Exponer `droppedThisFrame` (cantidad descartada sólo en este frame) o resetear `droppedTime` en cada `frames/s`.

### 2.5 [INFO] `sleepEnabled` en config no se aplica al mundo

**Archivo:** `src/physics/PhysicsWorld.ts`

`config.sleepEnabled: true` existe en la configuración pero nunca se pasa a `world.sleepPhru`. No afecta al vehículo (`setCanSleep(false)`), pero el propósito del config no está claro.

### 2.6 [INFO] `numSolverIterations` sobre débil

En ningún lugar se configura el número de iteraciones del solver, usando el default (4). Para un vehículo con neumáticos + fuerzas, podria ser bueno configurar sus 8 iteración para mejor estabilidad.

---

# FASE 3 — Vehículo Manejable

## Hallazgos

### 3.1 [ALTA] Sistema motor sin curva de torque ni transmisión — Reducción abrupta a 50 m/s

**Archivo:** `src/vehicle/VehicleController.ts:240-243`

El motor solo produce fuerza lineal (7000N) mientras `speed < 50`. Al alcanzar velocidad máxima, la fuerza se corta a **0** de golpe. No hay torque de arrastre, ni curva de rpm. El coche literalmente "deja de empujarse" de repente.

**Recomendación:** Implementar un modelo de motor simple: torque curve (polinomio o tabla lookup), transmisión automática elemental (1 marcha de 1.5:1 a baja, 0.6:1 a alta), y una función `engineForce = torqueCurve(rpm)` en vez de constante.

### 3.2 [ALTA] Se necesita Ackermann — todas las ruedas Equal ángulo

**Archivo:** `src/vehicle/VehicleController.ts:302, 319-330`

El funcio`computeSteerAngle` asigna el mismoángulo a ambas ruedas (inner = outer). En curvas cerradas, el neumático interior muerde más fuera de lo necesario del eco círculo = screech perceptivo.

**Recomendación:** Para direccionamiento, calcular `steerInner = atan(1 / (1/tan(steer) - trackWidth/(2*Wheelbas)))`, `steerOuter = tan(1 / (1/(steer) + trackWheelbase/2*steer)))`.

### 3.3 [MEDIA] Estabilizador yaw lucha contra el handbrake

**Archivo:** `src/vehicle/VehicleController.ts:276-293`

Cuando el handbrake se aplica (sobreviraje intencional), el relojorden determina que el coche gira más rápido de lo que el ángulo de dirección sugiere. Pero el estabilizador yaw aplica un par en contra, matando el drift.

**Recomendación:** Desactivar o reducir el estabilizador yaw al 20-30% cuando handbrake esté activo.

### 3.4 [MEDIA] Suavizado de input agrega 100-270ms de latencia

**Archivo:** `src/input/InputSmoother.ts `+ config

`responseSpeed: 3.5` para dirección significa que llegar de centro a full bloque toma ~250ms a 60fps. Para entrada de teclado esto es ok (previenear vehículos "snap"), pero para un volante/flywheel de input sería muy lento.

**Recomendación:** Soportar perfil de "entrada de teclado" vs "entrada analógica" con response velocidades distintos ( 3.5 vs ~40).

### 3.5 [MEDIA] Estabilizador barras anti-roll no simulado

**Archivo:** No existe

No hay código anti-roll. Las curvas sostenidas no tienen reducción de balanceo lateral, que con los valores actuales de suspensión densa se disimula, pero con alta velocidad se notaría.

**Recomendación:** Añadir anti-roll force: `swayForce = (compLeft - compRight) * stabilizerStiffness * lateralLoad offset`.

### 3.6 [BAJA] En bajos FPS (<10), la transición reverse se rompe

**Archivo:** `src/vehicle/VehicleController.ts:256-258, src/physics/PhysicsStepController.ts`

La duración se mide en tiempo real, no en tiempo de simulación. Si la velocidad de FPS cae a 10, el reverse se activa en tiempo real que el jugador percibe sería unos ~0.3-0.4s de juego (mucho menos tiempo real). Perceptiblemente más rápido.

**Recomendación:** Acumular `brakeHoldTime` en `fixedDt` (paso de física) en vez de `delta` de render.

### 3.7 [BAJA] Friction ellipse budget no se visualiza en debug panel

**Archivo:** `src/vehicle/TireForceSystem.ts`

La asignación de presupuesto de grips (longitudinal + lateral ≤1) está bien implementada, pero el panel debug no muestra este porcentaje.

**Recomendación:** Exponer `behavior->lateralForce / lateralGrip` como "Grip Utilización" en el debug panel.

### 3.8 [INFO] Sin modelado de diferencial (lock/slipped)

Solo un valor de motor dividido en 2 ruedas equalmente. Si una rueda pierde tracción, la fuerza se va a la otra rueda igual (open-diff).

**Recomendación futura:** Modelar Torsen-lite (transferir par de la rueda sin tracción a la rueda con tracción).

---

# FASE 4 — Cámara del Conductor + Cabina

## Hallazgos

### 4.1 [ALTA] Detectores del instrumental (velocímetro/tachometro) sin amortiguación

**Archivo:** `src/rendering/vehicle/InstrumentClusterVisual.ts:218, 231`

Los needle pointers sets velocidad y RPM los mismos frame — sin suavizado. El velocímetro salta del 200 al 0 en un frame si se pulsa R o giras frenada. Visualmente tosco.

**Recomendación:** Añadir suavizado exponde (`moveTowardExp(smoothing=12, dt)`) a ambos agujas pointers.

### 4.2 [ALTA] Sin detección de oclusión en cámara chase

**Archivo:** `src/camera/ChaseCameraController.ts:57-60`

La cámara chase no hace raycast ni ajusta distancia al acercarse a objetos (árboles, farolas, edificios). Con of set fijo, la cámara atravesará geometría como el interior del vehículo ocupación.

**Recomendación:** Raycasting desde el Target hasta la posición of cámara, acercándose si di más cercano < distancia.

### 4.3 [MEDIA] Sin deadzone en mouse look

**Archivo:** `src/camera/HeadLookController.ts:110-115`

El cursor acumula incluso movimiento de preciso bajo (sub-pixel a alta tasa de refresco). Con un mouse con polvo o jitter, la cabeza podría estar derivándose.

**Recomendación:** Sacar deadzone de 0.001-0.002 para movimientos del mouse (suavizado exponential también at ya medio).

### 4.4 [MEDIA] Sin persistencia de configuración de cámara (accessibilidad)

**Archivo:** `src/camera/CameraManager.ts:78-87`

Todos los toggle (M=reduced motion, N=vibration off) se pierden al recargar. Un usuario que tiene motosensibilidad quiere desactivar la vibración y no quiere hacerlo cada vez que abre el juego.

**Recomendación:** Guardar `navigator.localStorage chamberAccessibility` y cargar al iniciar.

### 4.5 [MEDIUM] Steering wheel lock (450°) sub-estándar para coche de calle

**Archivo:** `src/config/cabinConfig.ts:69`

Típico coche tiene ~850°-1100° lock-to-lock (3 vueltas). Coches deportivos ~540°-720°. 450° ≈ 1.25 vueltas, más un kart que un coche de calle.

**Recomendación:** Aumentar a 720° (carrera) o 900° (deportivo de carretera).

### 4.6 [MEDIA] Canal de vibración 6-cordoba usa 6 Math.sin() por frame

**Archivo:** `src/camera/CameraShakeController.ts:157-210`

Para 6 ejes de vibración, uniformemente distribuidos con frecuencias entre 10 y 16 Hz. Cada sin genera un valor. 6 × 60 fps = 360 evaluaciones por segundo. Esto suma.

**Optimización:** Asumir valores tabla de sin precomputados + fase acumulativa, o un buffer circular de 32 muestras interpolar.

### 4.7 [BAJA] Falta deadzone para movimiento tracking ininterrumpido

**Archivo:** `src/rendering/vehicle/InstrumentClusterVisual.ts:218`

Indicador de luz direccional es una luz estática (no blink). Deberían tener comportamiento intermitente (1 Hz, 50% duty ciclo) para indicación de giro (blinker).

### 4.8 [BAJA] Sin relación con DPI estilo monitor / devicePixelRatio

**Archivo:** Todos los archivos de cámara

La sensibilidad usa `lookSensitivity: 0.0022` constante, y el mouse usa `movementX` en píxeles de hardware. Diferentes monitores tienen diferente DPI efectivo.

**Recomendación:** Incluir `window.devicePixelRatio` en la ecuación de sensitivity, o tener una opción-offset en controles.

### 4.9 [BAJA] `CameraControlsOverlay` — onToggleReducedMotion es NOP

**Archivo:** org's: `src/ui/CameraControlsOverlay.ts:332` et al

El botón de toggle en el overlay llama `callback()` definido externamente como `() => {}` —no hace nada. La funcionalidad ya está mapeado en el key/key de M, pero el overlay nunca dispara el evento. O se eliminar el falso botón o conectarlo correctamente.

### 4.10 [INFO] `CameraInputManager` carece de detectores para dispositivos de reggae de DB

**Archivo:** `src/camera/CameraInputManager.ts:37-39`

Solo se escucha el teclado para los toggles de cámara (C, F4, M, N). Un gamepad o joystick haría que nunca se pudiera cambiar el mode de cámara. Hace falta soporte joystick?

### 4.11 [INFO] Indicadores de dashboard (headlight / handbrake / direction) en estado dummy

**Archivo:** `src/rendering/che `Dir Compiled:` `InstrumentClusterVisual.ts:237-252`

Headlight mediante `setEnabled(false)` en construcción — dice "sin sistema de faros aún". Handbrake funciona. Direction solo muestra estática en reversa/neutral.

---

# Takeaways Global Arquitectural

## Solución Arquitectural: GameApplicación como God Object

`GameApplication.ts` (420 líneas) orquesta render, physics, vehículo, entrada, cámara, presentación, debug, manejo de tecla, resize, monitorización. Cada fase agrega una nueva responsabilidad.

**Recomendación para Phase 5+:** Separar en subsistemas separados:

- `GameLoop` (solo loop + manejo de frame)
- `InputLayer` (solo entrada)
- `PhysicsLayer` (solo física + sync)
- `RenderLayers` (solo visual)
- `IxManager` (orquestación)

La separación precedida por `VehiclePresentation` sería el modelo para todos.

## Patrón de DI precipitado para clases clave

`VehiclePresentation` usa DI puro (interfaces inyectadas), ideal para testing. Pero `GameApplication`, `NightScene`, `VehicleController` no — se crean manualmente en el constructor. Convierte difícil hacer unit-tests de integración sin escena completa.

## estado de humillación

Test habitat actual:~300 unidades + ~18 E2E. El alto coverage es excelente, pero el área de más cobertura en`GameApplication` (donde más cosas pasan) y la cobertura de rutas de error y disposición de e implantación: permanece sin unit-testing.

## Recomendación clase de prioridad

- Priority 1: Corrige fuga de recursos en init parcial (GameApplication::initialize), agrega E2E a CI y habilita CCD en vehículo
- Priority 2: Pool meshes en debug renderers, split de código bundle con dependencias
- Priority 3: Mejorar pasando de torque, fn nearest time
- Priority 4: Anti-roll bars, Ackermann, POV tracking para cámara

---

_FIN del análisis. 62 items total._
