/** Un solo lienzo, un solo bucle. La interfaz le dice qué enseñar y él pone los fotogramas. */
import * as THREE from 'three';
import { DEFAULT_LOOK } from '../../shared/look.ts';
import type { Look } from '../../shared/look.ts';
import type { Pose } from './hiker.ts';
import type { Route } from '../../shared/routes.ts';
import type { Place } from '../../shared/timeline.ts';
import { IslandsScene } from './islands.ts';
import { clamp, damp } from './math.ts';
import { StudioScene } from './studio.ts';
import type { Focus } from './studio.ts';
import { world } from './toon.ts';
import { TrailScene } from './trail-scene.ts';

export interface HikeView {
  place: Place;
  paused: boolean;
  arrivedAt: number | null;
}

export interface Insets {
  top: number;
  bottom: number;
  /** Solo lo tiene en cuenta el vestidor, que en pantallas anchas pone el armario a un lado. */
  right: number;
}

export class Engine {
  readonly renderer: THREE.WebGLRenderer;
  readonly islands = new IslandsScene();
  private trail: TrailScene | null = null;
  private studio: StudioScene | null = null;
  /** Se está en el vestidor. */
  inStudio = false;
  private look: Look = DEFAULT_LOOK;
  private pose: Pose = 'walk';
  private focus: Focus = 'todo';
  private hike: (() => HikeView) | null = null;
  private last = 0;
  private running = false;
  private pixelRatio: number;
  private readonly maxRatio: number;
  private saver = false;
  private insets: Insets = { top: 0, bottom: 0, right: 0 };
  /** Los márgenes en uso, que se acercan a los pedidos poco a poco. */
  private readonly eased: Insets = { top: 0, bottom: 0, right: 0 };
  /** Se deja de pintar cuando una pantalla opaca lo tapa todo. */
  covered = false;
  /** Se llama antes de pintar, para mover el carrusel con el dedo. */
  onFrame: ((dt: number) => void) | null = null;

  private samples = 0;
  private spent = 0;
  private smoothRuns = 0;

  private readonly canvas: HTMLCanvasElement;

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    // Lienzo opaco de verdad: el borde de las hojas usa el canal alfa y no debe calar la página.
    const context = canvas.getContext('webgl2', { alpha: false, antialias: true, powerPreference: 'high-performance' });
    if (!context) throw new Error('Este navegador no tiene WebGL 2.');
    this.renderer = new THREE.WebGLRenderer({ canvas, context });
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.toneMapping = THREE.NoToneMapping;
    this.maxRatio = Math.min(window.devicePixelRatio || 1, 2);
    this.pixelRatio = this.maxRatio;
    this.resize();
    new ResizeObserver(() => this.resize()).observe(canvas);
    document.addEventListener('visibilitychange', () => (this.last = 0));
  }

  start(): void {
    if (this.running) return;
    this.running = true;
    this.last = 0;
    this.renderer.setAnimationLoop(this.tick);
  }

  /** Zonas que tapa la interfaz. La cámara centra la escena en lo que queda libre. */
  setInsets(insets: Partial<Insets>, instant = false): void {
    this.insets = { ...this.insets, ...insets };
    if (instant) {
      Object.assign(this.eased, this.insets);
      this.frame();
    }
  }

  /** Ahorro de batería: 30 fotogramas por segundo y resolución sencilla. */
  setSaver(on: boolean): void {
    this.saver = on;
    this.pixelRatio = on ? Math.min(1, this.maxRatio) : this.maxRatio;
    this.resize();
  }

  private resize(): void {
    const width = Math.max(1, this.canvas.clientWidth);
    const height = Math.max(1, this.canvas.clientHeight);
    this.renderer.setPixelRatio(this.pixelRatio);
    this.renderer.setSize(width, height, false);
    this.frame();
    // Cambiar de tamaño borra el lienzo: se pinta ya para que no parpadee.
    if (this.running && !this.covered) this.paint();
  }

  private frame(): void {
    const width = Math.max(1, this.canvas.clientWidth);
    const height = Math.max(1, this.canvas.clientHeight);
    if (this.trail) this.trail.resize(width, height, this.eased.bottom - this.eased.top, this.pixelRatio);
    else if (this.inStudio) this.studio!.resize(width, height, this.eased);
    else this.islands.resize(width, height, this.eased.bottom, this.eased.top);
  }

  private easeInsets(dt: number): void {
    const { eased, insets } = this;
    if (Math.abs(eased.top - insets.top) + Math.abs(eased.bottom - insets.bottom) + Math.abs(eased.right - insets.right) < 0.5) return;
    eased.top = damp(eased.top, insets.top, 7, dt);
    eased.bottom = damp(eased.bottom, insets.bottom, 7, dt);
    eased.right = damp(eased.right, insets.right, 7, dt);
    this.frame();
  }

  /** Viste a todos los senderistas que haya en pantalla. */
  setLook(look: Look): void {
    this.look = look;
    this.islands.wear(look);
    this.trail?.wear(look);
    this.studio?.wear(look);
  }

  /** Abre el vestidor, que se monta la primera vez que hace falta. */
  async enterStudio(): Promise<void> {
    if (!this.studio) {
      const studio = new StudioScene(this.look);
      studio.resize(this.canvas.clientWidth || 1, this.canvas.clientHeight || 1, this.insets);
      studio.update(0);
      await this.renderer.compileAsync(studio.scene, studio.camera).catch(() => undefined);
      this.studio = studio;
      // Por si se ha cambiado algo mientras se preparaba.
      studio.wear(this.look);
      this.direct(this.pose, this.focus);
    }
  }

  /** Qué hace el senderista del vestidor y qué parte se mira. */
  direct(pose: Pose, focus: Focus): void {
    this.pose = pose;
    this.focus = focus;
    this.studio?.act(pose);
    this.studio?.look(focus);
  }

  nextShot(): void {
    this.trail?.nextShot();
  }

  showStudio(on: boolean): void {
    if (on && !this.studio) return;
    this.inStudio = on;
    Object.assign(this.eased, this.insets);
    this.frame();
  }

  /** Prepara la ruta entera (terreno y sombreadores) antes de enseñarla. */
  async enterTrail(route: Route, title: string, detail: string, hike: () => HikeView): Promise<void> {
    this.trail?.dispose();
    this.trail = null;
    const trail = new TrailScene(route, title, detail, this.look);
    this.hike = hike;
    const view = hike();
    trail.update({ dt: 0, place: view.place, paused: view.paused, arrived: null });
    await this.renderer.compileAsync(trail.scene, trail.camera).catch(() => undefined);
    this.trail = trail;
    Object.assign(this.eased, this.insets);
    this.frame();
    this.last = 0;
  }

  leaveTrail(): void {
    this.trail?.dispose();
    this.trail = null;
    this.hike = null;
    this.islands.dive = 0;
    Object.assign(this.eased, this.insets);
    this.frame();
  }

  get inTrail(): boolean {
    return this.trail !== null;
  }

  /** Color del cielo ahora mismo, para teñir la barra de estado del móvil. */
  get skyColor(): string {
    return `#${this.view.mood.skyTop.getHexString()}`;
  }

  private get view(): TrailScene | StudioScene | IslandsScene {
    return this.trail ?? (this.inStudio && this.studio ? this.studio : this.islands);
  }

  drag(dx: number, dy: number): void {
    if (this.trail) this.trail.drag(dx, dy);
    else if (this.inStudio) this.studio?.drag(dx, dy);
  }

  zoom(factor: number): void {
    this.trail?.zoom(factor);
  }

  private readonly tick = (now: number): void => {
    if (!this.last) {
      this.last = now;
      return;
    }
    const elapsed = now - this.last;
    if (this.saver && elapsed < 31) return;
    this.last = now;
    const dt = clamp(elapsed / 1000, 0, 0.1);
    world.uTime.value += dt;
    this.onFrame?.(dt);
    this.easeInsets(dt);
    if (this.covered) return;
    if (this.trail && this.hike) {
      const { place, paused, arrivedAt } = this.hike();
      const arrived = arrivedAt === null ? null : (Date.now() - arrivedAt) / 1000;
      this.trail.update({ dt, place, paused, arrived });
    } else if (this.inStudio) this.studio!.update(dt);
    else this.islands.update(dt);
    this.paint();
    this.adapt(elapsed);
  };

  private paint(): void {
    const { view } = this;
    this.renderer.render(view.scene, view.camera);
  }

  /** Si el dispositivo no llega, se baja la resolución; si le sobra, se recupera. */
  private adapt(elapsed: number): void {
    if (this.saver || elapsed > 200) return;
    this.spent += elapsed;
    if (++this.samples < 50) return;
    const average = this.spent / this.samples;
    this.samples = this.spent = 0;
    if (average > 21 && this.pixelRatio > 0.75) {
      this.smoothRuns = -4;
      this.pixelRatio = Math.max(0.75, this.pixelRatio - 0.25);
      this.resize();
    } else if (average < 17.4 && this.pixelRatio < this.maxRatio && ++this.smoothRuns > 10) {
      this.smoothRuns = 0;
      this.pixelRatio = Math.min(this.maxRatio, this.pixelRatio + 0.25);
      this.resize();
    }
  }
}
