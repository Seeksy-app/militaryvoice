import { useEffect, useRef, useState, type CSSProperties } from "react";
import { pictureFit, placePicture, type HeroFit } from "@shared/pictureFit";

/**
 * The one picture for every podcast website look. The box (className) decides the size; this decides how the picture sits in it:
 * a picture whose shape matches the box fills it, any other shape is shown whole on a soft blur of itself (nothing is ever cut
 * off, so the art's own title stays readable), and a logo is always shown whole. The rule lives in shared/pictureFit.ts.
 */
export function FitPicture({ src, alt = "", className = "", style, logo = false, lazy = false, place = null }: { src: string; alt?: string; className?: string; style?: CSSProperties; logo?: boolean; lazy?: boolean; /** How the host placed it (their main picture only); null = the rule above. */ place?: HeroFit | null }) {
  const box = useRef<HTMLSpanElement>(null);
  const [pic, setPic] = useState({ w: 0, h: 0 });
  const [size, setSize] = useState({ w: 0, h: 0 });
  useEffect(() => {
    const el = box.current;
    if (!el || logo) return;
    const read = () => setSize({ w: el.clientWidth, h: el.clientHeight });
    read();
    if (typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(read);
    ro.observe(el);
    return () => ro.disconnect();
  }, [logo]);
  const whole = logo || pictureFit(pic.w, pic.h, size.w, size.h) === "whole";
  const at = place && !logo ? placePicture(place, pic.w, pic.h, size.w, size.h) : null;
  if (at) {
    // Half a pixel of slack, so rounding never shows a hairline of blur round a picture that covers its box.
    const covers = at.left <= 0.5 && at.top <= 0.5 && at.left + at.width >= size.w - 0.5 && at.top + at.height >= size.h - 0.5;
    return (
      <span ref={box} className={`relative block overflow-hidden ${className}`} style={style}>
        {!covers && <img src={src} alt="" aria-hidden="true" className="absolute inset-0 h-full w-full scale-125 object-cover opacity-60 blur-2xl" />}
        <img src={src} alt={alt} onLoad={(e) => setPic({ w: e.currentTarget.naturalWidth, h: e.currentTarget.naturalHeight })} className="absolute block max-w-none" style={at} data-testid="placed-picture" />
      </span>
    );
  }
  return (
    <span ref={box} className={`relative block overflow-hidden ${className}`} style={style}>
      {whole && !logo && <img src={src} alt="" aria-hidden="true" className="absolute inset-0 h-full w-full scale-125 object-cover opacity-60 blur-2xl" />}
      <img
        src={src}
        alt={alt}
        loading={lazy ? "lazy" : undefined}
        onLoad={(e) => setPic({ w: e.currentTarget.naturalWidth, h: e.currentTarget.naturalHeight })}
        className={`relative block h-full w-full ${whole ? "object-contain" : "object-cover"}`}
      />
    </span>
  );
}
