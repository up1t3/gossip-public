import React, { useEffect, useRef } from 'react';

interface InteractiveBackgroundProps {
  theme: 'dark' | 'light' | 'coffee';
}

export const InteractiveBackground: React.FC<InteractiveBackgroundProps> = React.memo(({ theme }) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const mouseRef = useRef<{ x: number; y: number; active: boolean }>({ x: 0, y: 0, active: false });

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let animationFrameId = 0;
    let isPaused = typeof document !== 'undefined' ? document.hidden : false;
    let particles: Array<{
      x: number;
      y: number;
      vx: number;
      vy: number;
      radius: number;
      color: string;
    }> = [];

    const resizeCanvas = () => {
      if (!canvas) return;
      canvas.width = window.innerWidth;
      canvas.height = window.innerHeight;
      initParticles();
    };

    const getColors = () => {
      switch (theme) {
        case 'light':
          return {
            particleColors: ['rgba(82, 82, 91, 0.14)', 'rgba(113, 113, 122, 0.11)', 'rgba(161, 161, 170, 0.12)'],
            lineColor: 'rgba(82, 82, 91, 0.03)',
            mouseLineColor: 'rgba(39, 39, 42, 0.07)',
          };
        case 'coffee':
          return {
            particleColors: ['rgba(213, 206, 163, 0.22)', 'rgba(200, 169, 126, 0.20)', 'rgba(166, 123, 91, 0.22)'],
            lineColor: 'rgba(213, 206, 163, 0.04)',
            mouseLineColor: 'rgba(200, 169, 126, 0.12)',
          };
        case 'dark':
        default:
          return {
            particleColors: ['rgba(230, 222, 200, 0.18)', 'rgba(200, 182, 158, 0.14)', 'rgba(161, 161, 170, 0.12)'],
            lineColor: 'rgba(214, 199, 178, 0.03)',
            mouseLineColor: 'rgba(230, 222, 200, 0.10)',
          };
      }
    };

    const initParticles = () => {
      if (!canvas) return;
      particles = [];
      const colors = getColors().particleColors;
      const count = Math.min(Math.floor((canvas.width * canvas.height) / 35000), 40);
      for (let i = 0; i < count; i++) {
        particles.push({
          x: Math.random() * canvas.width,
          y: Math.random() * canvas.height,
          vx: (Math.random() - 0.5) * 0.25,
          vy: (Math.random() - 0.5) * 0.25,
          radius: Math.random() * 1.8 + 1,
          color: colors[Math.floor(Math.random() * colors.length)],
        });
      }
    };

    window.addEventListener('resize', resizeCanvas);
    resizeCanvas();

    const handleMouseMove = (e: MouseEvent) => {
      mouseRef.current.x = e.clientX;
      mouseRef.current.y = e.clientY;
      mouseRef.current.active = true;
    };

    const handleMouseLeave = () => {
      mouseRef.current.active = false;
    };

    window.addEventListener('mousemove', handleMouseMove);
    document.addEventListener('mouseleave', handleMouseLeave);

    const animate = () => {
      if (isPaused || !canvas || !ctx) {
        animationFrameId = 0;
        return;
      }
      const colors = getColors();

      ctx.clearRect(0, 0, canvas.width, canvas.height);

      for (let i = 0; i < particles.length; i++) {
        const p1 = particles[i];

        p1.x += p1.vx;
        p1.y += p1.vy;

        if (p1.x < 0 || p1.x > canvas.width) p1.vx *= -1;
        if (p1.y < 0 || p1.y > canvas.height) p1.vy *= -1;

        if (mouseRef.current.active) {
          const dx = mouseRef.current.x - p1.x;
          const dy = mouseRef.current.y - p1.y;
          const dist = Math.sqrt(dx * dx + dy * dy);
          const maxDist = 200;
          if (dist < maxDist) {
            const force = (maxDist - dist) / maxDist;
            // Легкое притяжение к курсору
            p1.x += (dx / dist) * force * 0.25;
            p1.y += (dy / dist) * force * 0.25;

            ctx.beginPath();
            ctx.moveTo(p1.x, p1.y);
            ctx.lineTo(mouseRef.current.x, mouseRef.current.y);
            ctx.strokeStyle = colors.mouseLineColor;
            ctx.lineWidth = force * 0.8;
            ctx.stroke();
          }
        }

        for (let j = i + 1; j < particles.length; j++) {
          const p2 = particles[j];
          const dx = p1.x - p2.x;
          const dy = p1.y - p2.y;
          const dist = Math.sqrt(dx * dx + dy * dy);
          if (dist < 130) {
            ctx.beginPath();
            ctx.moveTo(p1.x, p1.y);
            ctx.lineTo(p2.x, p2.y);
            ctx.strokeStyle = colors.lineColor;
            ctx.lineWidth = ((130 - dist) / 130) * 0.6;
            ctx.stroke();
          }
        }

        ctx.beginPath();
        ctx.arc(p1.x, p1.y, p1.radius, 0, Math.PI * 2);
        ctx.fillStyle = p1.color;
        ctx.fill();
      }

      animationFrameId = requestAnimationFrame(animate);
    };

    const handleVisibilityChange = () => {
      if (typeof document !== 'undefined' && document.hidden) {
        isPaused = true;
        if (animationFrameId) {
          cancelAnimationFrame(animationFrameId);
          animationFrameId = 0;
        }
      } else {
        isPaused = false;
        if (!animationFrameId) {
          animate();
        }
      }
    };

    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', handleVisibilityChange);
    }
    if (!isPaused) {
      animate();
    }

    return () => {
      window.removeEventListener('resize', resizeCanvas);
      window.removeEventListener('mousemove', handleMouseMove);
      document.removeEventListener('mouseleave', handleMouseLeave);
      if (typeof document !== 'undefined') {
        document.removeEventListener('visibilitychange', handleVisibilityChange);
      }
      if (animationFrameId) {
        cancelAnimationFrame(animationFrameId);
      }
    };
  }, [theme]);

  return (
    <canvas
      ref={canvasRef}
      className="fixed inset-0 w-full h-full pointer-events-none z-0 opacity-75"
    />
  );
});
