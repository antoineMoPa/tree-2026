import * as THREE from "three";
import { FullscreenPass, PingPongField, createFieldTarget, createShaderPassMaterial } from "../core/gpu-pass";
import { LOGS, SIM_EXTENT, SIM_GRID, projectToSolverPlane } from "../scene/fireplace-layout";
import type { BurnState } from "./burn-state";
import { createObstacleMask } from "./obstacle-mask";
import {
  ADVECT_AND_BURN, ADVECT_VELOCITY, APPLY_FORCES, CLEAR_FIELD, MEASURE_CURL,
  MEASURE_DIVERGENCE, RELAX_PRESSURE, SUBTRACT_PRESSURE_GRADIENT,
} from "./solver-shaders";

const PRESSURE_ITERATIONS = 40;
const SUBSTEPS = 2;
const MAX_FRAME_DT = 1 / 30;

export const FIRE_TUNING = {
  damping: 1.6,
  buoyancy: 12.0,
  smokeWeight: 0.6,
  vorticity: 1.6,
  turbulence: 0.6,
  draft: 2.2,
  sideDrag: 2.0,
  frontBackFeed: 0.45,
  fuelRate: 62.0,
  burnRate: 12.0,
  heatRelease: 2.2,
  sootYield: 0.22,
  cooling: 6.5,
  radiative: 3.0,
  smokeFade: 0.55,
} as const;

type Uniforms = Record<string, THREE.IUniform>;

/** GPU stable-fluids fire: buoyant hot gas, wood-gas combustion and smoke. */
export class FireSolver {
  readonly velocity = new PingPongField(SIM_GRID.columns, SIM_GRID.rows, THREE.LinearFilter);
  readonly scalars = new PingPongField(SIM_GRID.columns, SIM_GRID.rows, THREE.LinearFilter);
  readonly pressure = new PingPongField(SIM_GRID.columns, SIM_GRID.rows, THREE.NearestFilter);
  readonly curl = createFieldTarget(SIM_GRID.columns, SIM_GRID.rows, THREE.NearestFilter);
  readonly divergence = createFieldTarget(SIM_GRID.columns, SIM_GRID.rows, THREE.NearestFilter);
  readonly mask: THREE.DataTexture;
  readonly solidCells: Uint8Array;

  private readonly pass = new FullscreenPass();
  private readonly shared: Uniforms;
  private readonly materials: Record<"advectVelocity" | "curl" | "forces" | "burn" | "divergence" | "pressure" | "project" | "clear", THREE.ShaderMaterial>;
  private readonly logParams: THREE.Vector4[];

  constructor(private readonly renderer: THREE.WebGLRenderer) {
    const { texture, solid } = createObstacleMask();
    this.mask = texture;
    this.solidCells = solid;
    this.shared = {
      uMask: { value: this.mask },
      uTexel: { value: new THREE.Vector2(1 / SIM_GRID.columns, 1 / SIM_GRID.rows) },
      uDomain: { value: new THREE.Vector2(SIM_EXTENT.width, SIM_EXTENT.height) },
      uCellSize: { value: SIM_EXTENT.width / SIM_GRID.columns },
      uDt: { value: 1 / 120 },
      uTime: { value: 0 },
    };
    const logEnds = LOGS.map(log => {
      const a = projectToSolverPlane(log.start), b = projectToSolverPlane(log.end);
      return new THREE.Vector4(a.x, a.y, b.x, b.y);
    });
    this.logParams = LOGS.map(log => new THREE.Vector4(log.radius, 0, log.seed, 0));
    const t = FIRE_TUNING;
    const make = (shader: string, uniforms: Uniforms = {}) =>
      createShaderPassMaterial(shader, { ...this.shared, ...uniforms }, { LOG_COUNT: LOGS.length });
    this.materials = {
      advectVelocity: make(ADVECT_VELOCITY, { uVelocity: { value: null }, uDamping: { value: t.damping } }),
      curl: make(MEASURE_CURL, { uVelocity: { value: null } }),
      forces: make(APPLY_FORCES, {
        uVelocity: { value: null }, uScalars: { value: null }, uCurl: { value: this.curl.texture },
        uBuoyancy: { value: t.buoyancy }, uSmokeWeight: { value: t.smokeWeight }, uVorticity: { value: t.vorticity },
        uTurbulence: { value: t.turbulence }, uDraft: { value: t.draft }, uSideDrag: { value: t.sideDrag },
      }),
      burn: make(ADVECT_AND_BURN, {
        uScalars: { value: null }, uVelocity: { value: null },
        uFuelRate: { value: t.fuelRate }, uBurnRate: { value: t.burnRate }, uHeatRelease: { value: t.heatRelease },
        uSootYield: { value: t.sootYield }, uCooling: { value: t.cooling }, uRadiative: { value: t.radiative },
        uSmokeFade: { value: t.smokeFade },
        uLogEnds: { value: logEnds }, uLogParams: { value: this.logParams },
      }),
      divergence: make(MEASURE_DIVERGENCE, { uVelocity: { value: null }, uFrontBackFeed: { value: t.frontBackFeed } }),
      pressure: make(RELAX_PRESSURE, { uPressure: { value: null }, uDivergence: { value: this.divergence.texture } }),
      project: make(SUBTRACT_PRESSURE_GRADIENT, { uVelocity: { value: null }, uPressure: { value: null } }),
      clear: make(CLEAR_FIELD),
    };
    for (const target of [this.velocity.read, this.velocity.write, this.scalars.read, this.scalars.write, this.pressure.read, this.pressure.write, this.curl, this.divergence]) {
      this.pass.renderMaterialToTarget(renderer, this.materials.clear, target);
    }
  }

  /** Advances the fire by one display frame, split into fixed substeps. */
  advanceFire(frameDt: number, time: number, burn: BurnState): void {
    // A zero or negative step would turn damping into growth and fill the fields with NaN.
    if (!(frameDt > 0)) return;
    const dt = Math.min(frameDt, MAX_FRAME_DT) / SUBSTEPS;
    this.shared.uDt!.value = dt;
    burn.logs.forEach((log, i) => {
      const params = this.logParams[i];
      if (params) { params.y = log.gasRelease * (LOGS[i]?.gasShare ?? 1); params.w = log.glow; }
    });
    for (let step = 0; step < SUBSTEPS; step++) {
      this.shared.uTime!.value = time - (SUBSTEPS - 1 - step) * dt;
      this.runSubstep();
    }
  }

  private runField(material: THREE.ShaderMaterial, inputs: Record<string, THREE.Texture>, target: THREE.WebGLRenderTarget): void {
    for (const [name, texture] of Object.entries(inputs)) material.uniforms[name]!.value = texture;
    this.pass.renderMaterialToTarget(this.renderer, material, target);
  }

  private runSubstep(): void {
    const m = this.materials;
    this.runField(m.advectVelocity, { uVelocity: this.velocity.read.texture }, this.velocity.write);
    this.velocity.swapTargets();
    this.runField(m.burn, { uScalars: this.scalars.read.texture, uVelocity: this.velocity.read.texture }, this.scalars.write);
    this.scalars.swapTargets();
    this.runField(m.curl, { uVelocity: this.velocity.read.texture }, this.curl);
    this.runField(m.forces, { uVelocity: this.velocity.read.texture, uScalars: this.scalars.read.texture }, this.velocity.write);
    this.velocity.swapTargets();
    this.runField(m.divergence, { uVelocity: this.velocity.read.texture }, this.divergence);
    for (let i = 0; i < PRESSURE_ITERATIONS; i++) {
      this.runField(m.pressure, { uPressure: this.pressure.read.texture }, this.pressure.write);
      this.pressure.swapTargets();
    }
    this.runField(m.project, { uVelocity: this.velocity.read.texture, uPressure: this.pressure.read.texture }, this.velocity.write);
    this.velocity.swapTargets();
  }
}
