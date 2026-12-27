"use client";

import { useEffect, useRef, useState } from "react";
import * as THREE from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";

// A steaming thali, modelled and painted in code so it needs no image or model files. Decoration only.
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
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFShadowMap;
    box.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    const pmrem = new THREE.PMREMGenerator(renderer);
    scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    scene.environmentIntensity = 0.45;
    const camera = new THREE.PerspectiveCamera(32, 1, 0.1, 100);
    camera.position.set(0, 9.2, 8.2);
    camera.lookAt(0, 0.3, 0);
    scene.add(new THREE.HemisphereLight("#fff1de", "#3a2a14", 0.7));
    const sun = new THREE.DirectionalLight("#ffe8c4", 2.6);
    sun.position.set(-4, 8, 3);
    sun.castShadow = true;
    sun.shadow.mapSize.set(1024, 1024);
    Object.assign(sun.shadow.camera, { left: -5, right: 5, top: 5, bottom: -5 });
    sun.shadow.radius = 4;
    scene.add(sun);

    // Seeded, so the food looks the same on every visit.
    let seed = 7;
    const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    const between = (a: number, b: number) => a + random() * (b - a);

    // A painted surface: soft blotches of colour over a base, used as both colour and relief.
    const paint = (base: string, blotches: [color: string, count: number, size: number][], extra?: (c: CanvasRenderingContext2D) => void) => {
      const canvas = document.createElement("canvas");
      canvas.width = canvas.height = 512;
      const c = canvas.getContext("2d")!;
      c.fillStyle = base;
      c.fillRect(0, 0, 512, 512);
      for (const [color, count, size] of blotches) {
        for (let i = 0; i < count; i++) {
          const x = random() * 512, y = random() * 512, r = between(size * 0.4, size);
          const fade = c.createRadialGradient(x, y, 0, x, y, r);
          fade.addColorStop(0, color);
          fade.addColorStop(1, `${color}00`);
          c.fillStyle = fade;
          c.fillRect(x - r, y - r, r * 2, r * 2);
        }
      }
      extra?.(c);
      const texture = new THREE.CanvasTexture(canvas);
      texture.colorSpace = THREE.SRGBColorSpace;
      return texture;
    };
    const painted = (texture: THREE.Texture, options: THREE.MeshPhysicalMaterialParameters = {}) =>
      new THREE.MeshPhysicalMaterial({ map: texture, bumpMap: texture, bumpScale: 2, roughness: 0.55, ...options });
    const plain = (color: string, roughness = 0.55) => new THREE.MeshStandardMaterial({ color, roughness });

    const thali = new THREE.Group();
    scene.add(thali);
    const add = (geometry: THREE.BufferGeometry, material: THREE.Material, x = 0, y = 0, z = 0, parent: THREE.Object3D = thali) => {
      const mesh = new THREE.Mesh(geometry, material);
      mesh.position.set(x, y, z);
      mesh.castShadow = mesh.receiveShadow = true;
      parent.add(mesh);
      return mesh;
    };
    const lathe = (points: number[][], segments = 90) => new THREE.LatheGeometry(points.map(([x, y]) => new THREE.Vector2(x, y)), segments);

    // Steel plate with a raised rim, and a banana leaf on it
    const steel = new THREE.MeshStandardMaterial({ color: "#cfccc6", roughness: 0.3, metalness: 0.95, side: THREE.DoubleSide });
    add(lathe([[0, 0], [3.55, 0], [3.85, 0.3], [3.98, 0.32], [3.96, 0.25], [3.7, -0.08], [0, -0.1]]), steel);
    const leafShape = new THREE.Shape();
    leafShape.moveTo(-3.2, 0);
    leafShape.bezierCurveTo(-2.4, 2.5, 1.6, 2.7, 3.25, 0.15);
    leafShape.bezierCurveTo(1.8, -2.6, -2.2, -2.5, -3.2, 0);
    const leafTexture = paint("#2f6b25", [["#468a2e", 60, 120], ["#1f4d19", 40, 90]], (c) => {
      c.strokeStyle = "#8fbc5a66";
      c.lineWidth = 2;
      for (let x = -80; x < 560; x += 22) {
        c.beginPath(); c.moveTo(x, 256); c.quadraticCurveTo(x + 40, 140, x + 90, 0); c.stroke();
        c.beginPath(); c.moveTo(x, 256); c.quadraticCurveTo(x + 40, 372, x + 90, 512); c.stroke();
      }
      c.lineWidth = 9; c.strokeStyle = "#a9c96e"; c.beginPath(); c.moveTo(0, 256); c.lineTo(512, 256); c.stroke();
    });
    leafTexture.repeat.set(1 / 6.6, 1 / 5.2);
    leafTexture.offset.set(0.5, 0.5);
    add(new THREE.ShapeGeometry(leafShape, 48), painted(leafTexture, { roughness: 0.45, bumpScale: 1 }), 0, 0.02, 0).rotation.x = -Math.PI / 2;

    // Dosa: a crisp, roasted roll with the potato filling showing at both ends
    const dosaTexture = paint("#cf8a2c", [["#edb95c", 260, 26], ["#8d4b10", 70, 60], ["#f6d58c", 500, 7], ["#6e3608", 140, 14]]);
    const roll = new THREE.CylinderGeometry(0.46, 0.4, 4, 90, 60, true);
    const spots = roll.attributes.position;
    for (let i = 0; i < spots.count; i++) {
      const x = spots.getX(i), y = spots.getY(i), z = spots.getZ(i);
      const crisp = 1 + 0.035 * Math.sin(y * 9 + x * 14) + 0.025 * Math.sin(z * 23 + y * 5);
      const torn = Math.abs(y) > 1.9 ? 0.09 * Math.sin(Math.atan2(z, x) * 7) : 0;
      spots.setXYZ(i, x * crisp, y + torn, z * crisp * 0.62);
    }
    roll.computeVertexNormals();
    const dosa = new THREE.Group();
    dosa.position.set(0.25, 0.36, 1.35);
    dosa.rotation.y = 0.22;
    thali.add(dosa);
    const crust = painted(dosaTexture, { side: THREE.DoubleSide, roughness: 0.42, clearcoat: 0.35, bumpScale: 3 });
    // Laid on its side, so the flattened direction (local z) must end up pointing upwards.
    const shell = add(roll, crust, 0, 0, 0, dosa);
    shell.rotation.set(-Math.PI / 2, 0, -Math.PI / 2);
    const potato = painted(paint("#e2b51f", [["#f4d65a", 120, 40], ["#a97c0c", 90, 18], ["#5c7a1e", 40, 9]]), { roughness: 0.8 });
    for (const side of [-1, 1]) {
      for (let i = 0; i < 22; i++) add(new THREE.IcosahedronGeometry(between(0.07, 0.14), 1), potato, side * between(1.7, 2.02), between(-0.14, 0.08), between(-0.26, 0.26), dosa);
      const spiral = Array.from({ length: 60 }, (_, i) => {
        const a = i * 0.27, r = 0.41 - i * 0.0045;
        return new THREE.Vector3(side * (1.98 + i * 0.001), Math.sin(a) * r * 0.62, Math.cos(a) * r);
      });
      add(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(spiral), 120, 0.022, 6), crust, 0, 0, 0, dosa);
    }

    // Two medu vada at the front: a lumpy, deep-fried ring
    const fried = painted(paint("#b8701d", [["#e0a23f", 200, 34], ["#7a3f0a", 120, 22], ["#f0c468", 300, 7]]), { roughness: 0.6, bumpScale: 5 });
    for (const [x, z] of [[-0.85, 2.55], [0.35, 2.75]]) {
      const ring = new THREE.TorusGeometry(0.34, 0.2, 24, 60);
      const p = ring.attributes.position;
      for (let i = 0; i < p.count; i++) {
        const lump = 1 + 0.04 * Math.sin(p.getX(i) * 21) * Math.sin(p.getY(i) * 19) + 0.02 * Math.sin(p.getZ(i) * 37);
        p.setXYZ(i, p.getX(i) * lump, p.getY(i) * lump, p.getZ(i) * lump);
      }
      ring.computeVertexNormals();
      add(ring, fried, x, 0.2, z).rotation.x = -Math.PI / 2;
    }

    // Small pieces that sit in the food
    const leaf = new THREE.SphereGeometry(0.1, 12, 8);
    const green = plain("#3d7a22", 0.4), seedDark = plain("#2a1c10", 0.3);
    const sprinkle = (parent: THREE.Object3D, count: number, radius: number, y: number, geometry: THREE.BufferGeometry, material: THREE.Material, flat = 1) => {
      for (let i = 0; i < count; i++) {
        const a = random() * Math.PI * 2, r = Math.sqrt(random()) * radius;
        const piece = add(geometry, material, Math.cos(a) * r, y + between(-0.025, 0.035), Math.sin(a) * r, parent);
        piece.rotation.set(between(-0.4, 0.4), random() * 6.3, between(-0.4, 0.4));
        piece.scale.y = flat;
        if (flat < 1) piece.scale.z = 0.5;
      }
    };

    // Bowls of curry: a wrinkled, glossy surface plus the pieces that name the dish
    const bowl = lathe([[0, 0], [0.55, 0.02], [0.8, 0.5], [0.86, 0.56], [0.83, 0.58], [0.76, 0.52], [0.5, 0.1], [0, 0.08]], 56);
    const curry = (x: number, z: number, base: string, blotches: [string, number, number][], gloss: number) => {
      const group = new THREE.Group();
      group.position.set(x, 0.03, z);
      thali.add(group);
      add(bowl, steel, 0, 0, 0, group);
      const surface = new THREE.RingGeometry(0.001, 0.75, 56, 14);
      const p = surface.attributes.position;
      for (let i = 0; i < p.count; i++) {
        const u = p.getX(i), v = p.getY(i);
        p.setZ(i, 0.022 * Math.sin(u * 11 + v * 4) * Math.sin(v * 9 - u * 3) + 0.04 * (1 - (u * u + v * v) / 0.56));
      }
      surface.computeVertexNormals();
      add(surface, painted(paint(base, blotches), { roughness: 0.3, clearcoat: gloss, clearcoatRoughness: 0.2 }), 0, 0.45, 0, group).rotation.x = -Math.PI / 2;
      return group;
    };

    const paneer = curry(-2.3, -0.55, "#b83a0e", [["#e2661c", 90, 60], ["#8c2406", 60, 40], ["#f29a2e", 60, 22]], 0.9);
    const cube = new RoundedBoxGeometry(0.26, 0.17, 0.26, 3, 0.05);
    const white = painted(paint("#f6e9c8", [["#e2a24a", 30, 70], ["#fffaf0", 60, 40]]), { roughness: 0.5 });
    sprinkle(paneer, 9, 0.5, 0.52, cube, white);
    sprinkle(paneer, 12, 0.6, 0.55, leaf, green, 0.18);
    const cream = new THREE.CatmullRomCurve3(Array.from({ length: 30 }, (_, i) => new THREE.Vector3(Math.cos(i * 0.4) * i * 0.017, 0.51, Math.sin(i * 0.4) * i * 0.017)));
    add(new THREE.TubeGeometry(cream, 90, 0.018, 6), plain("#fff3df", 0.25), 0, 0, 0, paneer);

    const sambar = curry(-1.1, -2.05, "#c9730d", [["#e79a1c", 100, 50], ["#9a4b06", 50, 40], ["#f7c54a", 80, 12]], 0.85);
    sprinkle(sambar, 5, 0.45, 0.5, new THREE.CylinderGeometry(0.07, 0.07, 0.4, 10).rotateZ(Math.PI / 2), plain("#6f7f22", 0.45));
    sprinkle(sambar, 6, 0.5, 0.49, new RoundedBoxGeometry(0.2, 0.09, 0.14, 2, 0.04), plain("#c8341c", 0.35));
    sprinkle(sambar, 7, 0.55, 0.5, new THREE.SphereGeometry(0.09, 14, 8, 0, Math.PI * 2, 0, 1.6), plain("#d9a0b8", 0.35));
    sprinkle(sambar, 8, 0.6, 0.52, leaf, green, 0.18);

    const coconut = curry(1.1, -2.05, "#eee6d0", [["#fffdf4", 140, 30], ["#cfc3a0", 160, 9], ["#b9c48a", 30, 26]], 0.25);
    sprinkle(coconut, 45, 0.6, 0.51, new THREE.SphereGeometry(0.028, 8, 6), seedDark);
    sprinkle(coconut, 6, 0.4, 0.53, leaf, green, 0.18);
    sprinkle(coconut, 2, 0.3, 0.55, new THREE.ConeGeometry(0.05, 0.5, 10).rotateZ(Math.PI / 2), plain("#8f1d0c", 0.35));

    const mint = curry(2.3, -0.55, "#4d7c16", [["#7ba524", 130, 28], ["#2f5608", 130, 16], ["#a6c552", 90, 8]], 0.55);
    sprinkle(mint, 70, 0.62, 0.5, new THREE.IcosahedronGeometry(0.025, 0), plain("#3c6a10", 0.5));
    sprinkle(mint, 4, 0.3, 0.55, leaf, green, 0.18);

    // Rice, grain by grain
    const mound = { x: -0.15, z: -0.35, r: 0.98, h: 0.62 };
    const rice = plain("#fbf4e2", 0.62);
    add(new THREE.SphereGeometry(mound.r * 0.93, 40, 16, 0, Math.PI * 2, 0, Math.PI / 2), rice, mound.x, 0.02, mound.z).scale.y = mound.h * 0.9;
    const grains = new THREE.InstancedMesh(new THREE.CapsuleGeometry(0.025, 0.11, 3, 6), rice, 1900);
    const one = new THREE.Object3D();
    for (let i = 0; i < grains.count; i++) {
      const a = i * 2.39996, r = Math.sqrt((i + 0.5) / grains.count);
      one.position.set(mound.x + Math.cos(a) * r * mound.r, 0.04 + mound.h * Math.sqrt(1 - r * r) * between(0.93, 1.05), mound.z + Math.sin(a) * r * mound.r);
      one.rotation.set(between(1.2, 1.95), 0, random() * 6.3);
      one.updateMatrix();
      grains.setMatrixAt(i, one.matrix);
    }
    grains.castShadow = grains.receiveShadow = true;
    thali.add(grains);
    for (const [dx, dz] of [[-0.15, 0], [0.12, 0.14], [0.05, -0.18]]) {
      const top = add(leaf, green, mound.x + dx, mound.h + 0.08, mound.z + dz);
      top.scale.set(2, 0.2, 0.9);
      top.rotation.y = random() * 6;
    }

    // Aroma: soft wisps that rise from the hot dishes, widen and fade
    const wisp = document.createElement("canvas");
    wisp.width = wisp.height = 128;
    const w = wisp.getContext("2d")!;
    for (let i = 0; i < 26; i++) {
      const x = 64 + Math.sin(i * 0.55) * 16 + between(-6, 6), y = 112 - i * 3.8;
      const fade = w.createRadialGradient(x, y, 0, x, y, 16);
      fade.addColorStop(0, "rgba(255,255,255,0.16)");
      fade.addColorStop(1, "rgba(255,255,255,0)");
      w.fillStyle = fade;
      w.fillRect(0, 0, 128, 128);
    }
    const wispTexture = new THREE.CanvasTexture(wisp);
    const sources: [number, number, number][] = [[-2.3, 0.7, -0.55], [-1.1, 0.7, -2.05], [mound.x, 0.8, mound.z], [-0.8, 0.7, 1.55], [1.1, 0.7, 1.15]];
    const steam = sources.flatMap(([x, y, z], s) => [0, 1, 2, 3].map((k) => {
      const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: wispTexture, transparent: true, depthWrite: false }));
      scene.add(sprite);
      return { sprite, from: new THREE.Vector3(x, y, z), offset: k / 4 + s * 0.13 };
    }));
    const place = new THREE.Vector3();
    const breathe = (t: number) => {
      thali.updateMatrixWorld();
      steam.forEach(({ sprite, from, offset }, i) => {
        const life = (t * 0.16 + offset) % 1;
        thali.localToWorld(place.copy(from));
        sprite.position.set(place.x + Math.sin(t * 0.9 + i + life * 4) * 0.18 * life, place.y + 0.2 + life * 2.1, place.z);
        sprite.scale.set(0.55 + life * 0.75, 1 + life * 0.9, 1);
        sprite.material.opacity = Math.sin(Math.PI * life) * 0.55;
        sprite.material.rotation = Math.sin(t * 0.4 + i) * 0.18;
      });
    };

    const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const draw = (t: number) => {
      breathe(t);
      renderer.render(scene, camera);
    };
    const resize = () => {
      const { clientWidth: width, clientHeight: height } = box;
      renderer.setSize(width, height);
      camera.aspect = width / height;
      camera.fov = width / height < 1.35 ? 42 : 33; // narrow screens: step back so the plate fits
      camera.updateProjectionMatrix();
      draw(2);
    };
    const sizes = new ResizeObserver(resize);
    sizes.observe(box);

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
      thali.rotation.y += (Math.sin(t * 0.25) * 0.2 + pointer.x * 0.7 - thali.rotation.y) * 0.04;
      scene.rotation.x += (pointer.y * 0.12 - scene.rotation.x) * 0.04;
      draw(t);
    });

    return () => {
      renderer.setAnimationLoop(null);
      sizes.disconnect();
      watcher.disconnect();
      window.removeEventListener("pointermove", move);
      scene.traverse((o) => {
        if (!(o instanceof THREE.Mesh || o instanceof THREE.Sprite)) return;
        o.geometry.dispose();
        const material = o.material as THREE.MeshStandardMaterial;
        material.map?.dispose();
        material.dispose();
      });
      scene.environment?.dispose();
      pmrem.dispose();
      renderer.dispose();
      renderer.domElement.remove();
    };
  }, []);

  return <div ref={holder} className={failed ? "scene flat" : "scene"} aria-hidden="true" />;
}
