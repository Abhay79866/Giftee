'use client';

import React from 'react';

interface StudioSliderProps {
  id: string;
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  formatValue?: (value: number) => string;
  accentColor?: string;
  onChange: (value: number) => void;
}

export function StudioSlider({
  id,
  label,
  value,
  min,
  max,
  step,
  formatValue,
  accentColor = '#f43f5e',
  onChange,
}: StudioSliderProps) {
  const display = formatValue ? formatValue(value) : String(value);
  const percent = ((value - min) / (max - min)) * 100;

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between gap-3">
        <label
          htmlFor={id}
          className="text-xs font-medium text-zinc-300 select-none"
        >
          {label}
        </label>
        <span className="font-mono text-xs tabular-nums text-zinc-400">
          {display}
        </span>
      </div>
      <div className="relative flex items-center h-5">
        <input
          id={id}
          type="range"
          min={min}
          max={max}
          step={step}
          value={value}
          onChange={(e) => onChange(parseFloat(e.target.value))}
          className="studio-slider"
          style={
            {
              '--slider-accent': accentColor,
              background: `linear-gradient(to right, ${accentColor} 0%, ${accentColor} ${percent}%, rgba(255,255,255,0.12) ${percent}%, rgba(255,255,255,0.12) 100%)`,
            } as React.CSSProperties
          }
        />
      </div>
    </div>
  );
}
