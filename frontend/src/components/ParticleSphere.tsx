import { useEffect, useRef } from 'react';
import * as THREE from 'three';

export function ParticleSphere({ theme }: { theme: 'light' | 'dark' }) {
  const boxRef = useRef<HTMLDivElement | null>(null);
  const canvasWrapRef = useRef<HTMLDivElement | null>(null);
  const materialRef = useRef<THREE.PointsMaterial | null>(null);

  useEffect(() => {
    if (materialRef.current) {
      materialRef.current.color.set(theme === 'dark' ? '#34D399' : '#059669');
    }
  }, [theme]);

  useEffect(() => {
    const container = canvasWrapRef.current;
    const box = boxRef.current;
    if (!container || !box) return;

    const tamanho = 128;
    const qtdParticulas = 900;

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(50, 1, 0.1, 100);
    camera.position.z = 2.5;

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'high-performance' });
    } catch {
      return;
    }
    renderer.setSize(tamanho, tamanho);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    container.innerHTML = '';
    container.appendChild(renderer.domElement);

    // Distribuição Fibonacci — mantém exatamente a esfera de partículas clássica
    const posicoes = new Float32Array(qtdParticulas * 3);
    const anguloDourado = Math.PI * (3 - Math.sqrt(5));
    for (let i = 0; i < qtdParticulas; i++) {
      const y = 1 - (i / (qtdParticulas - 1)) * 2;
      const r = Math.sqrt(Math.max(0, 1 - y * y));
      const theta = anguloDourado * i;
      posicoes[i * 3] = Math.cos(theta) * r;
      posicoes[i * 3 + 1] = y;
      posicoes[i * 3 + 2] = Math.sin(theta) * r;
    }

    const geometria = new THREE.BufferGeometry();
    geometria.setAttribute('position', new THREE.Float32BufferAttribute(posicoes, 3));

    const material = new THREE.PointsMaterial({
      size: 0.045,
      color: new THREE.Color(theme === 'dark' ? '#34D399' : '#059669'),
      transparent: true,
      opacity: 0.9,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    materialRef.current = material;

    const pontos = new THREE.Points(geometria, material);
    const grupo = new THREE.Group();
    grupo.add(pontos);
    scene.add(grupo);

    // Rotação contínua estritamente sobre o próprio eixo central (sem deslocar X/Y)
    const axisY = new THREE.Vector3(0, 1, 0);
    const axisX = new THREE.Vector3(1, 0, 0);

    let velY = 0.012;
    let velX = 0.004;
    let targetDirY = 0.012;
    let targetDirX = 0.004;
    let alvoEscala = 1;
    let escalaAtual = 1;
    let prevClientX: number | null = null;
    let prevClientY: number | null = null;

    const onPointerEnter = (e: PointerEvent) => {
      prevClientX = e.clientX;
      prevClientY = e.clientY;
      alvoEscala = 1.08;
    };

    const onPointerMove = (e: PointerEvent) => {
      if (prevClientX === null || prevClientY === null) {
        prevClientX = e.clientX;
        prevClientY = e.clientY;
        return;
      }
      const dx = e.clientX - prevClientX;
      const dy = e.clientY - prevClientY;
      prevClientX = e.clientX;
      prevClientY = e.clientY;

      if (Math.hypot(dx, dy) < 0.5) return;

      // Impulso suave proporcional ao movimento do cursor sobre a esfera
      const impulsoY = Math.max(-0.075, Math.min(0.075, dx * 0.0028));
      const impulsoX = Math.max(-0.065, Math.min(0.065, dy * 0.0028));
      velY = velY * 0.55 + impulsoY * 0.85;
      velX = velX * 0.55 + impulsoX * 0.85;

      // Atualiza a direção contínua de rolagem no próprio eixo conforme o cursor
      const mag = Math.hypot(dx, dy) || 1;
      targetDirY = (dx / mag) * 0.014;
      targetDirX = (dy / mag) * 0.008;
    };

    const onPointerLeave = () => {
      prevClientX = null;
      prevClientY = null;
      alvoEscala = 1;
    };

    box.addEventListener('pointerenter', onPointerEnter);
    box.addEventListener('pointermove', onPointerMove, { passive: true });
    box.addEventListener('pointerleave', onPointerLeave);

    let raf = 0;
    let ativo = true;

    const animar = () => {
      if (!ativo) return;
      // Converge com inércia suave para a velocidade-direção de cruzeiro no próprio eixo
      velY += (targetDirY - velY) * 0.045;
      velX += (targetDirX - velX) * 0.045;

      grupo.rotateOnWorldAxis(axisY, velY);
      grupo.rotateOnWorldAxis(axisX, velX);

      escalaAtual += (alvoEscala - escalaAtual) * 0.12;
      grupo.scale.setScalar(escalaAtual);

      renderer.render(scene, camera);
      raf = requestAnimationFrame(animar);
    };
    raf = requestAnimationFrame(animar);

    const onVisibility = () => {
      const estavaAtivo = ativo;
      ativo = !document.hidden;
      if (ativo && !estavaAtivo) raf = requestAnimationFrame(animar);
    };
    document.addEventListener('visibilitychange', onVisibility);

    return () => {
      ativo = false;
      cancelAnimationFrame(raf);
      box.removeEventListener('pointerenter', onPointerEnter);
      box.removeEventListener('pointermove', onPointerMove);
      box.removeEventListener('pointerleave', onPointerLeave);
      document.removeEventListener('visibilitychange', onVisibility);
      geometria.dispose();
      material.dispose();
      renderer.dispose();
    };
  }, []);

  return (
    <div
      ref={boxRef}
      className="relative grid h-32 w-32 cursor-grab place-items-center overflow-hidden rounded-full border border-[var(--border)] bg-[var(--surface)] shadow-[var(--shadow-lg)] transition-[transform,border-color,box-shadow] duration-300 ease-out hover:border-[var(--royal)]"
      style={{
        boxShadow:
          theme === 'dark'
            ? '0 14px 36px -4px rgba(52, 211, 153, 0.28)'
            : '0 14px 36px -4px rgba(5, 150, 105, 0.24)',
      }}
    >
      <div ref={canvasWrapRef} className="h-full w-full [&>canvas]:block" />
    </div>
  );
}
