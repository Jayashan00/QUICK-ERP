import { useEffect, useState, type CSSProperties } from 'react';
import './snowfall.css';

// End this Christmas season at midnight in Sri Lanka after December 31.
const snowEndsAt = Date.parse('2027-01-01T00:00:00+05:30');

const flakes = Array.from({ length: 42 }, (_, index) => ({
  left: `${((index * 37) % 101)}%`,
  size: `${3 + (index % 5)}px`,
  duration: `${12 + (index % 11)}s`,
  delay: `${-(index * 1.7)}s`,
  drift: `${(index % 2 ? 1 : -1) * (20 + (index % 6) * 12)}px`,
  opacity: 0.3 + (index % 4) * 0.13,
}));

export function Snowfall() {
  const [paused, setPaused] = useState(false);
  const [expired, setExpired] = useState(() => Date.now() >= snowEndsAt);

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;

    const checkExpiry = () => {
      const remaining = snowEndsAt - Date.now();
      setExpired(remaining <= 0);
      if (remaining > 0) {
        // Keep long waits within the browser's timeout limit.
        timer = setTimeout(checkExpiry, Math.min(remaining, 86_400_000));
      }
    };

    checkExpiry();
    return () => clearTimeout(timer);
  }, []);

  if (expired) return null;

  return (
    <div className="snowfall" data-paused={paused}>
      <div className="snowfall__flakes" aria-hidden="true">
        {flakes.map((flake, index) => (
          <span
            key={index}
            className="snowfall__flake"
            style={{
              left: flake.left,
              width: flake.size,
              height: flake.size,
              opacity: flake.opacity,
              animationDuration: flake.duration,
              animationDelay: flake.delay,
              '--snow-drift': flake.drift,
            } as CSSProperties}
          />
        ))}
      </div>
      <button
        type="button"
        className="snowfall__toggle"
        aria-pressed={paused}
        onClick={() => setPaused((value) => !value)}
      >
        {paused ? 'Resume snow' : 'Pause snow'}
      </button>
    </div>
  );
}
