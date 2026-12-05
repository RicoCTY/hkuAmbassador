"use client";

import { useEffect, useRef, useState } from "react";
import { useEventListener } from "usehooks-ts";
import { live2dSettingsFromZip } from "@/lib/live2d/from-zip";
import { useStage } from "@/stores/stage";

type CoreModel = {
  addParameterValueById: (id: string, value: number, weight?: number) => void;
  setParameterValueById: (id: string, value: number, weight?: number) => void;
  getParameterValueById: (id: string) => number;
};

type Live2DHandle = {
  focus: (x: number, y: number) => void;
  motion: (group: string) => Promise<boolean>;
  expression: (id?: string | number) => Promise<boolean>;
  core: CoreModel;
  destroy: () => void;
};

const RELEASE_DURATION_MS = 200;
const HANDOFF_HOLD_MS = 500;

function smoothstep(t: number) {
  return t * t * (3 - 2 * t);
}

type CubismCoreModel = {
  drawables: { renderOrders?: ArrayLike<number> };
  renderOrders?: ArrayLike<number>;
};

function supportCubism5RenderOrder(CubismModel: {
  prototype: { getDrawableRenderOrders: (this: { _model: CubismCoreModel }) => ArrayLike<number> };
}) {
  const proto = CubismModel.prototype as {
    getDrawableRenderOrders: (this: { _model: CubismCoreModel }) => ArrayLike<number>;
    cubism5RenderOrder?: boolean;
  };
  if (proto.cubism5RenderOrder) return;
  const original = proto.getDrawableRenderOrders;
  proto.getDrawableRenderOrders = function getDrawableRenderOrders() {
    return this._model.drawables.renderOrders ?? this._model.renderOrders ?? original.call(this);
  };
  proto.cubism5RenderOrder = true;
}

const HEAD_BREATH_PEAK: Record<string, number> = {
  ParamAngleX: 1.5,
  ParamAngleY: 1,
  ParamAngleZ: 1,
  ParamBodyAngleX: 1.2,
};

function calmHeadMotion(live: {
  getBounds: () => { x: number; y: number; width: number; height: number };
  internalModel: {
    breath?: { getParameters: () => { parameterId?: string; peak: number }[] };
    updateFocus: () => void;
    focusController: { x: number; y: number; focus: (x: number, y: number) => void };
    coreModel: CoreModel;
    idParamEyeBallX: string;
    idParamEyeBallY: string;
    idParamAngleX: string;
    idParamAngleY: string;
    idParamAngleZ: string;
    idParamBodyAngleX: string;
  };
}) {
  for (const parameter of live.internalModel.breath?.getParameters() ?? []) {
    const peak = parameter.parameterId ? HEAD_BREATH_PEAK[parameter.parameterId] : undefined;
    if (peak !== undefined) parameter.peak = peak;
  }

  const internal = live.internalModel;
  internal.updateFocus = function updateFocus() {
    const x = internal.focusController.x;
    const y = internal.focusController.y;
    internal.coreModel.addParameterValueById(internal.idParamEyeBallX, x);
    internal.coreModel.addParameterValueById(internal.idParamEyeBallY, y);
    internal.coreModel.addParameterValueById(internal.idParamAngleX, x * 8);
    internal.coreModel.addParameterValueById(internal.idParamAngleY, y * 6);
    internal.coreModel.addParameterValueById(internal.idParamAngleZ, x * y * -4);
    internal.coreModel.addParameterValueById(internal.idParamBodyAngleX, x * 3);
  };
}

function lookAtPointer(
  live: {
    getBounds: () => { x: number; y: number; width: number; height: number };
    internalModel: { focusController: { focus: (x: number, y: number) => void } };
  },
  pointer: { x: number; y: number } | null,
  stage: DOMRect,
) {
  if (!pointer) {
    live.internalModel.focusController.focus(0, 0);
    return;
  }
  const bounds = live.getBounds();
  const faceX = bounds.x + bounds.width * 0.5;
  const faceY = bounds.y + bounds.height * 0.22;
  const dx = (pointer.x - stage.left - faceX) / Math.max(bounds.width * 0.85, 1);
  const dy = (pointer.y - stage.top - faceY) / Math.max(bounds.height * 0.45, 1);
  const lookX = Math.max(-1, Math.min(1, dx)) * 0.45;
  const lookY = Math.max(-1, Math.min(1, dy)) * 0.45;
  live.internalModel.focusController.focus(lookX, -lookY);
}

export function Live2DStage({
  model,
  onProgress,
  onReady,
  onError,
}: {
  model: ArrayBuffer | string | null;
  onProgress?: (percent: number) => void;
  onReady?: () => void;
  onError?: () => void;
}) {
  const host = useRef<HTMLDivElement>(null);
  const pointer = useRef<{ x: number; y: number; at: number } | null>(null);
  const character = useRef<Live2DHandle | null>(null);
  const callbacksRef = useRef({ onProgress, onReady, onError });
  callbacksRef.current = { onProgress, onReady, onError };
  const [message, setMessage] = useState<string | null>(null);

  useEventListener("pointermove", (event) => {
    pointer.current = { x: event.clientX, y: event.clientY, at: performance.now() };
  });

  useEventListener("pointerleave", () => {
    pointer.current = null;
  });

  useEffect(() => {
    const element = host.current;
    if (!element || !model) return;
    let cancelled = false;
    let observer: ResizeObserver | null = null;
    let trickleTimer: number | null = null;
    let app: { destroy: (removeView?: boolean, stageOptions?: { children?: boolean }) => void } | null = null;

    const stopTrickle = () => {
      if (trickleTimer !== null) {
        window.clearInterval(trickleTimer);
        trickleTimer = null;
      }
    };

    const mount = async () => {
      if (!window.Live2DCubismCore) {
        setMessage("core");
        callbacksRef.current.onError?.();
        return;
      }
      setMessage(null);
      callbacksRef.current.onProgress?.(45);
      const PIXI = await import("pixi.js");
      window.PIXI = PIXI;
      callbacksRef.current.onProgress?.(56);
      const cubismMod = (await import("pixi-live2d-display/cubism4")) as typeof import("pixi-live2d-display/cubism4") & {
        CubismModel?: Parameters<typeof supportCubism5RenderOrder>[0];
      };
      const { Cubism4ModelSettings, Live2DModel } = cubismMod;
      if (cubismMod.CubismModel) supportCubism5RenderOrder(cubismMod.CubismModel);
      if (cancelled) return;

      // eslint-disable-next-line @typescript-eslint/no-explicit-any -- pixi-live2d zip settings typing is narrower than runtime
      let settings: any = model;
      if (typeof model !== "string") {
        callbacksRef.current.onProgress?.(64);
        const json = await live2dSettingsFromZip(model.slice(0));
        const modelSettings = new Cubism4ModelSettings(json as never);
        modelSettings.resolveURL = (file) => file;
        settings = modelSettings;
      }

      const view = new PIXI.Application({
        backgroundAlpha: 0,
        antialias: true,
        autoDensity: true,
        resolution: Math.min(window.devicePixelRatio || 1, 2),
        resizeTo: element,
      });
      element.appendChild(view.view as HTMLCanvasElement);

      let trickle = 68;
      callbacksRef.current.onProgress?.(trickle);
      trickleTimer = window.setInterval(() => {
        trickle = Math.min(92, trickle + (94 - trickle) * 0.14);
        callbacksRef.current.onProgress?.(trickle);
      }, 120);

      const live = await Live2DModel.from(settings, { autoInteract: false });
      stopTrickle();
      if (cancelled) {
        live.destroy();
        view.destroy(true, { children: true });
        return;
      }

      view.stage.addChild(live);
      const fit = () => {
        const bounds = live.getLocalBounds();
        const baseScale = Math.min(element.clientWidth / bounds.width, element.clientHeight / bounds.height);
        const scale = baseScale * 1.2;
        live.scale.set(scale);
        live.anchor.set(0.5, 0.5);
        const drawnHeight = bounds.height * scale;
        const topGap = Math.max(8, element.clientHeight * 0.02);
        const bottomGap = Math.max(12, element.clientHeight * 0.03);
        const minY = topGap + drawnHeight / 2;
        const preferredY = element.clientHeight - bottomGap - drawnHeight / 2;
        live.position.set(element.clientWidth / 2, Math.max(minY, preferredY));
      };
      fit();
      calmHeadMotion(live as unknown as Parameters<typeof calmHeadMotion>[0]);
      observer = new ResizeObserver(() => fit());
      observer.observe(element);

      const internalSettings = live.internalModel.settings as {
        motions?: Record<string, unknown>;
        expressions?: { Name?: string; name?: string }[];
      };
      const motions = Object.keys(internalSettings.motions ?? {});
      const expressionNames = (internalSettings.expressions ?? [])
        .map((item) => item.Name || item.name || "")
        .filter(Boolean);
      const idleGroup = motions.find((group) => /idle/i.test(group)) ?? motions[0];

      let lastMotionNonce = 0;
      let lastExpression: string | null = null;
      let gestureTimer = 0;

      // Smoothed procedural pose offsets applied strictly AFTER model.saveParameters()
      // (inside beforeModelUpdate) so they NEVER accumulate into Cubism's saved parameter state
      // during idle motion loop fade-in/fade-out transitions.
      let smoothAngleX = 0;
      let smoothAngleY = 0;
      let smoothAngleZ = 0;
      let smoothMouthSmile = 0;
      let lastPoseMs = performance.now();

      const motionManager = live.internalModel.motionManager as {
        update: (model: CoreModel, now: number) => boolean;
      };
      const hookedUpdate = motionManager.update.bind(motionManager) as (model: CoreModel, now: number) => boolean;
      let releaseRemainingMs = 0;
      let handoffRemainingMs = 0;
      let lastForcedOpen = 0;
      let lastForcedForm = 0;
      let lastUpdateMs = performance.now();

      motionManager.update = function updateWithLipSync(coreModel: CoreModel, now: number) {
        const updated = hookedUpdate(coreModel, now);
        const wall = performance.now();
        const timeDeltaMs = Math.max(0, wall - lastUpdateMs);
        lastUpdateMs = wall;
        const state = useStage.getState();

        if (state.phase === "speaking") {
          lastForcedOpen = state.mouthOpen;
          lastForcedForm = state.mouthForm;
          releaseRemainingMs = RELEASE_DURATION_MS;
          handoffRemainingMs = HANDOFF_HOLD_MS;
          coreModel.setParameterValueById("ParamMouthOpenY", state.mouthOpen);
          coreModel.setParameterValueById("ParamMouthForm", state.mouthForm);
          return updated;
        }

        if (releaseRemainingMs <= 0) {
          if (handoffRemainingMs > 0) {
            handoffRemainingMs = Math.max(0, handoffRemainingMs - timeDeltaMs);
            coreModel.setParameterValueById("ParamMouthOpenY", 0);
            coreModel.setParameterValueById("ParamMouthForm", 0);
          }
          return updated;
        }

        releaseRemainingMs = Math.max(0, releaseRemainingMs - timeDeltaMs);
        const blend = smoothstep(1 - releaseRemainingMs / RELEASE_DURATION_MS);
        const motionOpen = coreModel.getParameterValueById("ParamMouthOpenY");
        const motionForm = coreModel.getParameterValueById("ParamMouthForm");
        coreModel.setParameterValueById("ParamMouthOpenY", lastForcedOpen * (1 - blend) + motionOpen * blend);
        coreModel.setParameterValueById("ParamMouthForm", lastForcedForm * (1 - blend) + motionForm * blend);
        return updated;
      };

      const onBeforeModelUpdate = () => {
        const state = useStage.getState();
        const core = live.internalModel.coreModel as CoreModel;
        const nowMs = performance.now();
        const dtSec = Math.min(0.1, Math.max(0.001, (nowMs - lastPoseMs) / 1000));
        lastPoseMs = nowMs;
        const time = nowMs / 1000;

        // Target procedural pose offsets (all gentle and bounded; smoothly eased to avoid snapping)
        let targetX = 0;
        let targetY = 0;
        let targetZ = 0;
        let targetSmile = 0;

        if (state.phase === "thinking" || state.expression === "thinking") {
          targetZ = 4.5 * Math.sin(time * 1.1);
          targetY = 2.5;
        } else if (state.expression === "pointing") {
          targetX = 6;
        } else if (state.phase !== "speaking" && (state.expression === "happy" || state.expression === "welcome")) {
          targetSmile = 0.25;
        }

        if (gestureTimer > 0) {
          gestureTimer = Math.max(0, gestureTimer - dtSec * 1000);
          targetY += Math.sin((gestureTimer / 600) * Math.PI * 2) * 5;
        }

        const ease = 1 - Math.exp(-dtSec * 6);
        smoothAngleX += (targetX - smoothAngleX) * ease;
        smoothAngleY += (targetY - smoothAngleY) * ease;
        smoothAngleZ += (targetZ - smoothAngleZ) * ease;
        smoothMouthSmile += (targetSmile - smoothMouthSmile) * ease;

        if (Math.abs(smoothAngleX) > 0.01) core.addParameterValueById("ParamAngleX", smoothAngleX);
        if (Math.abs(smoothAngleY) > 0.01) core.addParameterValueById("ParamAngleY", smoothAngleY);
        if (Math.abs(smoothAngleZ) > 0.01) core.addParameterValueById("ParamAngleZ", smoothAngleZ);
        if (state.phase !== "speaking" && Math.abs(smoothMouthSmile) > 0.01) {
          core.addParameterValueById("ParamMouthForm", smoothMouthSmile);
        }
      };

      const internalEmitter = live.internalModel as unknown as {
        on?: (event: string, fn: () => void) => void;
        off?: (event: string, fn: () => void) => void;
      };
      internalEmitter.on?.("beforeModelUpdate", onBeforeModelUpdate);

      const tick = () => {
        const state = useStage.getState();
        const nowMs = performance.now();

        // Relax eye/head focus smoothly back to center when the pointer has been still for 4s.
        const activePointer = pointer.current && nowMs - pointer.current.at < 4000 ? pointer.current : null;
        lookAtPointer(live, activePointer, element.getBoundingClientRect());

        // Trigger named Cubism expression if present on the model
        if (state.expression && state.expression !== lastExpression) {
          lastExpression = state.expression;
          const matchedExpr = expressionNames.find((name) =>
            name.toLowerCase().includes(state.expression!.toLowerCase()),
          );
          if (matchedExpr) void live.expression(matchedExpr);
        } else if (!state.expression) {
          lastExpression = null;
        }

        // Trigger named Cubism motion if present, else run procedural nod gesture
        if (state.motionNonce !== lastMotionNonce) {
          lastMotionNonce = state.motionNonce;
          const requested = state.motion?.toLowerCase() ?? "";
          const matchedMotion =
            motions.find((group) => requested && group.toLowerCase().includes(requested)) ?? idleGroup;
          if (matchedMotion) void live.motion(matchedMotion);
          gestureTimer = 600;
        }
      };

      view.ticker.add(tick);
      app = view;
      character.current = {
        focus: (x, y) => live.focus(x, y),
        motion: (group) => live.motion(group),
        expression: (id) => live.expression(id),
        core: live.internalModel.coreModel as CoreModel,
        destroy: () => {
          internalEmitter.off?.("beforeModelUpdate", onBeforeModelUpdate);
          live.destroy();
        },
      };
      callbacksRef.current.onReady?.();
    };

    void mount().catch((error: unknown) => {
      stopTrickle();
      setMessage(error instanceof Error ? error.message : "The Live2D model could not load.");
      callbacksRef.current.onError?.();
    });

    return () => {
      cancelled = true;
      stopTrickle();
      observer?.disconnect();
      character.current?.destroy();
      character.current = null;
      app?.destroy(true, { children: true });
      element.replaceChildren();
    };
  }, [model]);

  return (
    <div ref={host} className="absolute inset-0" data-testid="live2d-stage">
      {message ? <p className="sr-only">{message}</p> : null}
    </div>
  );
}
