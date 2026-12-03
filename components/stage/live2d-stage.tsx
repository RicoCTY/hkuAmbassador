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

export function Live2DStage({ model }: { model: ArrayBuffer | string | null }) {
  const host = useRef<HTMLDivElement>(null);
  const pointer = useRef({ x: 0, y: 0 });
  const character = useRef<Live2DHandle | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  useEventListener("pointermove", (event) => {
    pointer.current = { x: event.clientX, y: event.clientY };
  });

  useEffect(() => {
    const element = host.current;
    if (!element || !model) return;
    let cancelled = false;
    let observer: ResizeObserver | null = null;
    let app: { destroy: (removeView?: boolean, stageOptions?: { children?: boolean }) => void } | null = null;

    const mount = async () => {
      if (!window.Live2DCubismCore) {
        setMessage("core");
        return;
      }
      setMessage(null);
      const PIXI = await import("pixi.js");
      window.PIXI = PIXI;
      const { Cubism4ModelSettings, Live2DModel } = await import("pixi-live2d-display/cubism4");
      if (cancelled) return;

      // eslint-disable-next-line @typescript-eslint/no-explicit-any -- pixi-live2d zip settings typing is narrower than runtime
      let settings: any = model;
      if (typeof model !== "string") {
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
      const live = await Live2DModel.from(settings, { autoInteract: false });
      if (cancelled) {
        live.destroy();
        view.destroy(true, { children: true });
        return;
      }

      view.stage.addChild(live);
      const fit = () => {
        const bounds = live.getLocalBounds();
        const baseScale = Math.min(element.clientWidth / bounds.width, element.clientHeight / bounds.height);
        const scale = baseScale * 1.5;
        live.scale.set(scale);
        live.anchor.set(0.5, 0.5);
        const drawnHeight = bounds.height * scale;
        live.position.set(element.clientWidth / 2, drawnHeight * 0.44);
      };
      fit();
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

      let blink = 0;
      let lastMotionNonce = 0;
      let lastExpression: string | null = null;
      let gestureTimer = 0;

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

      const tick = () => {
        const state = useStage.getState();
        const core = live.internalModel.coreModel as CoreModel;
        const time = performance.now() / 1000;

        // Idle breathing & subtle head sway
        core.addParameterValueById("ParamAngleX", Math.sin(time * 0.6) * 4);
        core.addParameterValueById("ParamAngleY", Math.sin(time * 0.37) * 2);

        // Intent-driven procedural fallback poses when models lack custom motions
        if (state.phase === "thinking" || state.expression === "thinking") {
          core.addParameterValueById("ParamAngleZ", 8 * Math.sin(time * 1.4));
          core.addParameterValueById("ParamAngleY", 4);
        } else if (state.expression === "happy" || state.expression === "welcome") {
          core.addParameterValueById("ParamMouthForm", 0.5);
        } else if (state.expression === "pointing") {
          core.addParameterValueById("ParamAngleX", 10);
        }

        if (gestureTimer > 0) {
          gestureTimer = Math.max(0, gestureTimer - view.ticker.deltaMS);
          core.addParameterValueById("ParamAngleY", Math.sin((gestureTimer / 600) * Math.PI * 2) * 8);
        }

        const rect = element.getBoundingClientRect();
        live.focus(pointer.current.x - rect.left, pointer.current.y - rect.top);

        blink += view.ticker.deltaMS;
        if (blink > 3200) {
          core.setParameterValueById("ParamEyeLOpen", blink < 3320 ? 0 : 1);
          core.setParameterValueById("ParamEyeROpen", blink < 3320 ? 0 : 1);
          if (blink > 3320) blink = 0;
        }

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
        destroy: () => live.destroy(),
      };
    };

    void mount().catch((error: unknown) => {
      setMessage(error instanceof Error ? error.message : "The Live2D model could not load.");
    });

    return () => {
      cancelled = true;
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
