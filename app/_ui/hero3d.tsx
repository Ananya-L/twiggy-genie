"use client";

import { useEffect, useRef, useState } from "react";
import * as THREE from "three";

// A thali of simple shapes that turns slowly and leans towards the pointer. Decoration only.
export default function Hero3D() {
  const holder = useRef<HTMLDivElement>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    const box = holder.current!;
    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    } catch {
      setFailed(true);
      return;
    }
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    box.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(32, 1, 0.1, 100);
    camera.position.set(0, 7.4, 9.4);
    camera.lookAt(0, 0.1, 0);
    scene.add(new THREE.HemisphereLight("#fff4e6", "#5a2b14", 1.6));
    const sun = new THREE.DirectionalLight("#ffffff", 2.4);
    sun.position.set(4, 8, 5);
    scene.add(sun);

    const material = (color: string, roughness = 0.6, metalness = 0) => new THREE.MeshStandardMaterial({ color, roughness, metalness });
    const thali = new THREE.Group();
    scene.add(thali);
    const add = (geometry: THREE.BufferGeometry, mat: THREE.Material, x: number, y: number, z: number, parent: THREE.Object3D = thali) => {
      const mesh = new THREE.Mesh(geometry, mat);
      mesh.position.set(x, y, z);
      parent.add(mesh);
      return mesh;
    };

    // Plate with a raised rim
    const steel = material("#d9d4cc", 0.28, 0.85);
    add(new THREE.CylinderGeometry(3.5, 3.3, 0.18, 72), steel, 0, 0, 0);
    add(new THREE.TorusGeometry(3.45, 0.13, 16, 90), steel, 0, 0.12, 0).rotation.x = Math.PI / 2;

    // Small bowls around the edge, each with a different curry
    const bowlShape = [[0, 0], [0.5, 0], [0.7, 0.45], [0.74, 0.5]].map(([x, y]) => new THREE.Vector2(x, y));
    const bowl = new THREE.LatheGeometry(bowlShape, 40);
    ["#c2410c", "#e8a317", "#3f7d20", "#f3ead8"].forEach((curry, i) => {
      const angle = -0.35 - i * 0.8;
      const x = Math.cos(angle) * 2.35, z = Math.sin(angle) * 2.35;
      const shell = add(bowl, steel, x, 0.1, z);
      (shell.material as THREE.MeshStandardMaterial).side = THREE.DoubleSide;
      add(new THREE.CircleGeometry(0.66, 40), material(curry, 0.35), x, 0.5, z).rotation.x = -Math.PI / 2;
    });

    // Rice mound with grains, and a folded dosa
    const rice = material("#fbf6ea", 0.9);
    add(new THREE.SphereGeometry(1.05, 40, 20, 0, Math.PI * 2, 0, Math.PI / 2), rice, -0.5, 0.08, 0.9).scale.y = 0.6;
    const grain = new THREE.CapsuleGeometry(0.028, 0.11, 3, 6);
    for (let i = 0; i < 220; i++) {
      const a = i * 2.4, r = Math.sqrt(i / 220);
      const g = add(grain, rice, -0.5 + Math.cos(a) * r, 0.1 + 0.63 * Math.sqrt(1 - r * r), 0.9 + Math.sin(a) * r);
      g.rotation.set(a, a * 1.7, Math.PI / 2);
    }
    // A rolled dosa: a long, slightly tapered tube lying on the plate.
    const dosa = add(new THREE.CylinderGeometry(0.3, 0.42, 2.8, 32, 1, true), material("#c4842a", 0.5), 1.25, 0.42, 0.8);
    dosa.rotation.set(Math.PI / 2, 0, 1.1);
    dosa.scale.z = 0.7;
    (dosa.material as THREE.MeshStandardMaterial).side = THREE.DoubleSide;
    for (const [at, r] of [[-1.4, 0.42], [1.4, 0.3]]) add(new THREE.TorusGeometry(r, 0.04, 8, 32), material("#8f5a17"), 0, at, 0, dosa).rotation.x = Math.PI / 2;

    // Pieces that float above the plate
    const floating = [
      add(new THREE.CapsuleGeometry(0.13, 0.75, 6, 14), material("#b91c1c", 0.3), -2.6, 1.9, -0.6, scene),
      add(new THREE.TorusGeometry(0.34, 0.09, 12, 36), material("#a8547c", 0.4), 2.4, 2.2, -1.4, scene),
      add(new THREE.SphereGeometry(0.3, 28, 18), material("#e3c42b", 0.45), 0.2, 2.6, -2.4, scene),
      add(new THREE.TetrahedronGeometry(0.55, 0), material("#d99a3d", 0.75), 3.1, 1.1, 1.4, scene),
      add(new THREE.SphereGeometry(0.22, 24, 14), material("#3f7d20", 0.5), -3.0, 0.9, 1.6, scene),
    ];
    floating[4].scale.set(1.5, 0.25, 0.8);

    const resize = () => {
      const { clientWidth: w, clientHeight: h } = box;
      renderer.setSize(w, h);
      camera.aspect = w / h;
      camera.fov = w / h < 1.35 ? 40 : 32; // narrow screens: step back so the plate fits
      camera.updateProjectionMatrix();
      renderer.render(scene, camera);
    };
    const sizes = new ResizeObserver(resize);
    sizes.observe(box);

    const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const pointer = { x: 0, y: 0 };
    const move = (e: PointerEvent) => {
      pointer.x = e.clientX / window.innerWidth - 0.5;
      pointer.y = e.clientY / window.innerHeight - 0.5;
    };
    window.addEventListener("pointermove", move);
    let visible = true;
    const watcher = new IntersectionObserver(([entry]) => { visible = entry.isIntersecting; });
    watcher.observe(box);

    renderer.setAnimationLoop(still ? null : (ms) => {
      if (!visible) return;
      const t = ms / 1000;
      thali.rotation.y = t * 0.16;
      scene.rotation.y += (pointer.x * 0.5 - scene.rotation.y) * 0.04;
      scene.rotation.x += (pointer.y * 0.2 - scene.rotation.x) * 0.04;
      floating.forEach((m, i) => {
        m.position.y += Math.sin(t * 1.2 + i * 1.7) * 0.004;
        m.rotation.x = t * 0.3 + i;
        m.rotation.z = t * 0.22 + i * 2;
      });
      renderer.render(scene, camera);
    });

    return () => {
      renderer.setAnimationLoop(null);
      sizes.disconnect();
      watcher.disconnect();
      window.removeEventListener("pointermove", move);
      scene.traverse((o) => {
        if (o instanceof THREE.Mesh) { o.geometry.dispose(); (o.material as THREE.Material).dispose(); }
      });
      renderer.dispose();
      renderer.domElement.remove();
    };
  }, []);

  return <div ref={holder} className={failed ? "scene flat" : "scene"} aria-hidden="true" />;
}
