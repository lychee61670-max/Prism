import type { ComponentProps, CSSProperties } from "react";

import "./slider.css";

type SliderProps = Omit<
  ComponentProps<"input">,
  "className" | "style" | "type" | "min" | "max" | "value"
> & {
  min: number;
  max: number;
  value: number;
};

export function Slider({ min, max, value, ...props }: SliderProps) {
  const progress = max > min ? Math.min(1, Math.max(0, (value - min) / (max - min))) : 0;
  const style = {
    "--slider-progress": `${progress * 100}%`,
    "--slider-fill-offset": `${0.5 - progress}rem`,
  } as CSSProperties;

  return (
    <input
      {...props}
      className="h-8 w-full min-w-0 appearance-none bg-transparent"
      data-slot="slider"
      type="range"
      min={min}
      max={max}
      value={value}
      style={style}
    />
  );
}
