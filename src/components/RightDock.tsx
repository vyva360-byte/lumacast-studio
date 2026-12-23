import { Repeat, SlidersHorizontal, Volume2 } from 'lucide-react';
import { useStudio } from '../state/store';
import type { RightTab } from '../types';
import { AudioMixer } from './AudioMixer';
import { ControlPanel } from './ControlPanel';
import { ReplayPanel } from './ReplayPanel';

const TABS: { id: RightTab; label: string; icon: typeof Volume2 }[] = [
  { id: 'audio', label: 'Mixer', icon: Volume2 },
  { id: 'control', label: 'Control', icon: SlidersHorizontal },
  { id: 'replay', label: 'Replay', icon: Repeat },
];

export function RightDock() {
  const tab = useStudio((s) => s.rightTab);
  const setRightTab = useStudio((s) => s.setRightTab);
  const audioCount = useStudio((s) => s.project.inputs.filter((i) => i.hasAudio).length);
  const replay = useStudio((s) => s.replay);
  const selectedId = useStudio((s) => s.selectedId);

  return (
    <aside className="right-dock panel" aria-label="Studio controls">
      <div className="dock-tabs" role="tablist" aria-label="Control panels">
        {TABS.map((item) => {
          const Icon = item.icon;
          const active = tab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              role="tab"
              aria-selected={active}
              className={`dock-tab ${active ? 'is-active' : ''}`}
              onClick={() => setRightTab(item.id)}
            >
              <Icon size={15} />
              <span>{item.label}</span>
              {item.id === 'audio' && audioCount > 0 && <span className="dock-tab-count">{audioCount}</span>}
              {item.id === 'replay' && replay.armed && <span className="dock-tab-live" title="Replay buffer armed" />}
              {item.id === 'control' && selectedId && <span className="dock-tab-dot" />}
            </button>
          );
        })}
      </div>
      <div className="dock-body">
        {tab === 'audio' && <AudioMixer />}
        {tab === 'control' && <ControlPanel />}
        {tab === 'replay' && <ReplayPanel />}
      </div>
    </aside>
  );
}
