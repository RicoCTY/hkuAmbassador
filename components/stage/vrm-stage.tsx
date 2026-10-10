"use client";

import { useEffect, useRef } from "react";
import { Canvas, useFrame } from "@react-three/fiber";
import { useGLTF } from "@react-three/drei";
import { VRMLoaderPlugin, type VRM } from "@pixiv/three-vrm";
import { useEventListener } from "usehooks-ts";
import * as THREE from "three";
import { useStage } from "@/stores/stage";

function Avatar({ url }: { url: string }) {
  const pointer = useRef({ x: 0, y: 0 });
  const gltf = useGLTF(url, false, false, (loader) => {
    loader.register((parser) => new VRMLoaderPlugin(parser as never) as never);
  });
  const vrm = (gltf.userData.vrm as VRM | undefined) ?? null;
  const look = useRef(new THREE.Object3D());

  useEventListener("pointermove", (event) => {
    pointer.current = {
      x: (event.clientX / window.innerWidth) * 2 - 1,
      y: -((event.clientY / window.innerHeight) * 2 - 1),
    };
  });

  useEffect(() => {
    if (!vrm) return;
    vrm.scene.rotation.y = Math.PI;
    if (vrm.lookAt) vrm.lookAt.target = look.current;
  }, [vrm]);

  useFrame((_, delta) => {
    if (!vrm) return;
    const mouth = useStage.getState().mouthOpen;
    vrm.expressionManager?.setValue("aa", mouth);
    look.current.position.set(pointer.current.x * 0.4, 1.4 + pointer.current.y * 0.2, 1);
    vrm.update(delta);
  });

  return (
    <>
      <primitive object={look.current} />
      <primitive object={gltf.scene} />
    </>
  );
}

export function VrmStage({ url }: { url: string | null }) {
  if (!url) return null;
  return (
    <div className="absolute inset-0" data-testid="vrm-stage">
      <Canvas camera={{ position: [0, 1.35, 1.7], fov: 28 }}>
        <ambientLight intensity={0.8} />
        <directionalLight position={[1.2, 2, 1.4]} intensity={1.2} />
        <Avatar url={url} />
      </Canvas>
    </div>
  );
}
