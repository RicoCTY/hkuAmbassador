"use client";

import { useEffect, useRef, useState } from "react";
import { useEventListener } from "usehooks-ts";
import { live2dSettingsFromZip } from "@/lib/live2d/from-zip";
import { useStage } from "@/stores/stage";

type Live2DHandle = {
  focus: (x: number, y: number) => void;
  motion: (group: string) => Promise<boolean>;
  expression: (id?: string | number) => Promise<boolean>;
  core: {
    addParameterValueById: (id: string, value: number, weight?: number) => void;
    setParameterValueById: (id: string, value: number, weight?: number) => void;
  };
  destroy: () => void;
};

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
      let settings: string | InstanceType<typeof Cubism4ModelSettings> = model;
      if (typeof model !== "string") {
        const json = await live2dSettingsFromZip(model.slice(0));
        const modelSettings = new Cubism4ModelSettings(json);
        modelSettings.resolveURL = (file) => file;
        settings = modelSettings;
      }
      const view = new PIXI.Application({
        backgroundAlpha: 0,
        antialias: true,
        autoDensity: true,
        resolution: window.devicePixelRatio || 1,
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
        const scale = Math.min(element.clientWidth / bounds.width, element.clientHeight / bounds.height) * 0.92;
        live.scale.set(scale);
        live.anchor.set(0.5, 0.5);
        live.position.set(element.clientWidth / 2, element.clientHeight * 0.62);
      };
      fit();
      const motions = Object.keys((live.internalModel.settings as { motions?: Record<string, unknown> }).motions ?? {});
      const talkGroup = motions.find((group) => /talk|speak|idle/i.test(group)) ?? motions[0];
      let blink = 0;
      let talked = false;
      const tick = () => {
        const state = useStage.getState();
        const core = live.internalModel.coreModel as Live2DHandle["core"];
        const time = performance.now() / 1000;
        core.addParameterValueById("ParamAngleX", Math.sin(time * 0.6) * 4);
        core.addParameterValueById("ParamAngleY", Math.sin(time * 0.37) * 2);
        core.setParameterValueById("ParamMouthOpenY", state.mouthOpen);
        const rect = element.getBoundingClientRect();
        live.focus(pointer.current.x - rect.left, pointer.current.y - rect.top);
        blink += view.ticker.deltaMS;
        if (blink > 3200) {
          core.setParameterValueById("ParamEyeLOpen", blink < 3320 ? 0 : 1);
          core.setParameterValueById("ParamEyeROpen", blink < 3320 ? 0 : 1);
          if (blink > 3320) blink = 0;
        }
        if (state.phase === "speaking" && talkGroup && !talked) {
          talked = true;
          void live.motion(talkGroup);
          void live.expression();
        }
        if (state.phase !== "speaking") talked = false;
      };
      view.ticker.add(tick);
      app = view;
      character.current = {
        focus: (x, y) => live.focus(x, y),
        motion: (group) => live.motion(group),
        expression: (id) => live.expression(id),
        core: live.internalModel.coreModel as Live2DHandle["core"],
        destroy: () => live.destroy(),
      };
    };

    void mount().catch((error: unknown) => {
      setMessage(error instanceof Error ? error.message : "The Live2D model could not load.");
    });

    return () => {
      cancelled = true;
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
