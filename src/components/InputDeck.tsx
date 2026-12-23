import { useState } from 'react';
import { useStore } from '../state/store';
import { useUiStore } from '../state/uiStore';
import { useStudioEngine } from '../engine/StudioEngine';
import { InputCard } from './InputCard';
import type { InputDef } from '../types';
import { Plus, Search } from 'lucide-react';

const filters = ['all', 'live', 'media', 'graphics', 'scenes'] as const;
type Filter = typeof filters[number];

export function InputDeck({ engine, onAdd }: { engine: ReturnType<typeof useStudioEngine>; onAdd: () => void }) {
  const project = useStore((state) => state.project);
  const selectedId = useStore((state) => state.selectedInputId);
  const filter = useUiStore((state) => state.inputFilter);
  const setFilter = useUiStore((state) => state.setInputFilter);
  const query = useUiStore((state) => state.inputQuery);
  const setQuery = useUiStore((state) => state.setInputQuery);

  const filtered = project.inputs.filter((input) => {
    const matchesFilter = filter === 'all'
      || (filter === 'live' && ['camera', 'screen', 'replay'].includes(input.type))
      || (filter === 'media' && ['video', 'image', 'audio'].includes(input.type))
      || (filter === 'graphics' && ['title', 'color', 'demo'].includes(input.type))
      || (filter === 'scenes' && input.type === 'scene');
    const matchesQuery = !query || input.name.toLowerCase().includes(query.toLowerCase());
    return matchesFilter && matchesQuery;
  });

  return (
    <section className="input-deck">
      <div className="section-head">
        <div>
          <p className="eyebrow">INPUTS</p>
          <h2>Source Deck</h2>
        </div>
        <button className="btn btn-accent" onClick={onAdd}><Plus size={14} />Add Input</button>
      </div>
      <div className="filter-row">
        <div className="filter-chips" role="tablist" aria-label="Input filters">
          {filters.map((item) => (
            <button key={item} className={filter === item ? 'active' : ''} onClick={() => setFilter(item)} role="tab" aria-selected={filter === item}>
              {item === 'all' ? 'All' : item[0].toUpperCase() + item.slice(1)}
            </button>
          ))}
        </div>
        <label className="search-field">
          <Search size={12} />
          <input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Find input" aria-label="Find input" />
        </label>
      </div>
      <div className="input-grid">
        {filtered.map((input) => (
          <InputCard
            key={input.id}
            input={input}
            selected={selectedId === input.id}
            onPreview={() => useStore.getState().setPreview(input.id)}
            onTake={() => engine.startTransition(input.id)}
            onSelect={() => useStore.getState().selectInput(input.id)}
          />
        ))}
        {filtered.length === 0 && <div className="empty-state">No inputs match this filter.</div>}
      </div>
    </section>
  );
}

export type { InputDef };