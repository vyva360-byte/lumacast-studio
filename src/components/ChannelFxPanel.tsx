import type { CSSProperties } from 'react';
import { RotateCcw } from 'lucide-react';
import { cloneChannelAudio, resolveChannelAudio } from '../lib/audio';
import { updateInput } from '../state/actions';
import type { ChannelAudio, InputDef } from '../types';
import { Toggle } from './ui';

function formatDb(db: number): string {
  const rounded = Math.round(db * 10) / 10;
  return `${rounded > 0 ? '+' : ''}${rounded.toFixed(1)} dB`;
}

function FxSlider({
  label,
  ariaLabel,
  value,
  min,
  max,
  step,
  display,
  onChange,
}: {
  label: string;
  ariaLabel: string;
  value: number;
  min: number;
  max: number;
  step: number;
  display: string;
  onChange: (next: number) => void;
}) {
  const pct = max > min ? ((value - min) / (max - min)) * 100 : 0;
  return (
    <label className="fx-slider-row">
      <span>{label}</span>
      <input
        type="range"
        className="fader"
        min={min}
        max={max}
        step={step}
        value={value}
        aria-label={ariaLabel}
        style={{ '--val': `${pct}%` } as CSSProperties}
        onChange={(event) => onChange(Number(event.target.value))}
      />
      <span className="fader-value mono">{display}</span>
    </label>
  );
}

export function ChannelProcessing({ input }: { input: InputDef }) {
  const cfg = resolveChannelAudio(input);
  const patch = (mutate: (draft: ChannelAudio) => void) => {
    updateInput(input.id, (current) => {
      const audio = cloneChannelAudio(resolveChannelAudio(current));
      mutate(audio);
      return { ...current, audio };
    });
  };

  return (
    <div className="chan-fx">
      <div className="chan-fx-head">
        <span className="chan-fx-title">Channel processing</span>
        <button
          type="button"
          className="text-btn tiny"
          onClick={() => updateInput(input.id, { audio: undefined })}
          title="Reset gain trim, EQ, dynamics and bus sends"
        >
          <RotateCcw size={11} /> Reset channel
        </button>
      </div>

      <div className="chan-fx-group">
        <span className="chan-fx-title">Sends</span>
        <div className="chan-sends" role="group" aria-label={`Bus sends for ${input.name}`}>
          {(['master', 'a', 'b'] as const).map((bus) => {
            const label = bus === 'master' ? 'Master' : bus === 'a' ? 'Bus A' : 'Bus B';
            const on = cfg.routing[bus];
            return (
              <button
                key={bus}
                type="button"
                data-bus={bus}
                className={`send-btn ${on ? 'is-on' : ''}`}
                aria-pressed={on}
                aria-label={`Send ${input.name} to ${label}`}
                title={`${on ? 'Stop sending' : 'Send'} ${input.name} to ${label}`}
                onClick={() =>
                  patch((draft) => {
                    draft.routing[bus] = !draft.routing[bus];
                  })
                }
              >
                {label}
              </button>
            );
          })}
        </div>
      </div>

      <FxSlider
        label="Gain trim"
        ariaLabel={`${input.name} gain trim`}
        value={cfg.gainDb}
        min={-24}
        max={24}
        step={0.5}
        display={formatDb(cfg.gainDb)}
        onChange={(gainDb) =>
          patch((draft) => {
            draft.gainDb = gainDb;
          })
        }
      />

      <div className="chan-fx-group">
        <span className="chan-fx-title">Equalizer</span>
        <FxSlider
          label="Low 180 Hz"
          ariaLabel={`${input.name} EQ low`}
          value={cfg.eq.low}
          min={-15}
          max={15}
          step={0.5}
          display={formatDb(cfg.eq.low)}
          onChange={(low) =>
            patch((draft) => {
              draft.eq.low = low;
            })
          }
        />
        <FxSlider
          label="Mid 1 kHz"
          ariaLabel={`${input.name} EQ mid`}
          value={cfg.eq.mid}
          min={-15}
          max={15}
          step={0.5}
          display={formatDb(cfg.eq.mid)}
          onChange={(mid) =>
            patch((draft) => {
              draft.eq.mid = mid;
            })
          }
        />
        <FxSlider
          label="High 6.5 kHz"
          ariaLabel={`${input.name} EQ high`}
          value={cfg.eq.high}
          min={-15}
          max={15}
          step={0.5}
          display={formatDb(cfg.eq.high)}
          onChange={(high) =>
            patch((draft) => {
              draft.eq.high = high;
            })
          }
        />
      </div>

      <div className="chan-fx-group">
        <div className="chan-fx-toggle">
          <div className="chan-fx-toggle-copy">
            <strong>Compressor</strong>
            <span>Evens out loud and quiet passages.</span>
          </div>
          <Toggle
            checked={cfg.compressor.enabled}
            onChange={(enabled) =>
              patch((draft) => {
                draft.compressor.enabled = enabled;
              })
            }
            label={`${input.name} compressor`}
          />
        </div>
        <FxSlider
          label="Threshold"
          ariaLabel={`${input.name} compressor threshold`}
          value={cfg.compressor.threshold}
          min={-60}
          max={0}
          step={1}
          display={`${Math.round(cfg.compressor.threshold)} dB`}
          onChange={(threshold) =>
            patch((draft) => {
              draft.compressor.threshold = threshold;
            })
          }
        />
        <FxSlider
          label="Ratio"
          ariaLabel={`${input.name} compressor ratio`}
          value={cfg.compressor.ratio}
          min={1}
          max={20}
          step={0.5}
          display={`${cfg.compressor.ratio.toFixed(1)} : 1`}
          onChange={(ratio) =>
            patch((draft) => {
              draft.compressor.ratio = ratio;
            })
          }
        />
      </div>

      <div className="chan-fx-group">
        <div className="chan-fx-toggle">
          <div className="chan-fx-toggle-copy">
            <strong>Noise gate</strong>
            <span>Closes the channel below the threshold.</span>
          </div>
          <Toggle
            checked={cfg.gate.enabled}
            onChange={(enabled) =>
              patch((draft) => {
                draft.gate.enabled = enabled;
              })
            }
            label={`${input.name} gate`}
          />
        </div>
        <FxSlider
          label="Threshold"
          ariaLabel={`${input.name} gate threshold`}
          value={cfg.gate.threshold}
          min={-70}
          max={0}
          step={1}
          display={`${Math.round(cfg.gate.threshold)} dB`}
          onChange={(threshold) =>
            patch((draft) => {
              draft.gate.threshold = threshold;
            })
          }
        />
        <FxSlider
          label="Release"
          ariaLabel={`${input.name} gate release`}
          value={cfg.gate.releaseMs}
          min={20}
          max={1000}
          step={10}
          display={`${Math.round(cfg.gate.releaseMs)} ms`}
          onChange={(releaseMs) =>
            patch((draft) => {
              draft.gate.releaseMs = releaseMs;
            })
          }
        />
      </div>

      <p className="chan-fx-note">Master feeds Record and Stream. Bus A and Bus B are alternate mixes for the headphone cue.</p>
    </div>
  );
}
