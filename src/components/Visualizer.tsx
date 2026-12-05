import { useEffect, useRef } from 'react';

interface VisualizerProps {
  analyser: AnalyserNode | null;
  isPlaying: boolean;
  accentRgb: string;
}

export function Visualizer({ analyser, isPlaying, accentRgb }: VisualizerProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let rafId: number | null = null;
    const dataArray = analyser ? new Uint8Array(analyser.frequencyBinCount) : null;

    function drawFlatLine(width: number, height: number) {
      if (!ctx) return;
      ctx.clearRect(0, 0, width, height);
      ctx.strokeStyle = `rgba(${accentRgb.replace(/ /g, ', ')}, 0.25)`;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(0, height / 2);
      ctx.lineTo(width, height / 2);
      ctx.stroke();
    }

    function renderFrame() {
      if (!canvas || !ctx) return;
      const dpr = window.devicePixelRatio || 1;
      const rect = canvas.getBoundingClientRect();
      const targetW = Math.max(1, Math.floor(rect.width * dpr));
      const targetH = Math.max(1, Math.floor(rect.height * dpr));
      if (canvas.width !== targetW || canvas.height !== targetH) {
        canvas.width = targetW;
        canvas.height = targetH;
      }

      const w = canvas.width;
      const h = canvas.height;

      if (!analyser || !dataArray || !isPlaying) {
        drawFlatLine(w, h);
        return;
      }

      analyser.getByteFrequencyData(dataArray);
      ctx.clearRect(0, 0, w, h);

      // Subtle center baseline
      ctx.strokeStyle = `rgba(${accentRgb.replace(/ /g, ', ')}, 0.16)`;
      ctx.lineWidth = Math.max(1, dpr * 0.75);
      ctx.beginPath();
      ctx.moveTo(0, h / 2);
      ctx.lineTo(w, h / 2);
      ctx.stroke();

      // Thin-line symmetric spectrum ribbon across lower/mid active bins
      const usableBins = Math.min(48, dataArray.length);
      const stepX = w / (usableBins - 1);

      ctx.strokeStyle = `rgba(${accentRgb.replace(/ /g, ', ')}, 0.85)`;
      ctx.lineWidth = Math.max(1.25, dpr * 1.1);
      ctx.beginPath();
      for (let i = 0; i < usableBins; i += 1) {
        const norm = dataArray[i] / 255;
        const x = i * stepX;
        const offset = norm * (h * 0.42);
        const y = h / 2 - (i % 2 === 0 ? offset : -offset);
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.stroke();

      rafId = window.requestAnimationFrame(renderFrame);
    }

    renderFrame();

    return () => {
      if (rafId !== null) {
        window.cancelAnimationFrame(rafId);
      }
    };
  }, [analyser, isPlaying, accentRgb]);

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      className="h-6 w-full rounded-sm"
    />
  );
}
