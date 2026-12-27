import { useMemo, useState, type DragEvent } from 'react';
import { AlertTriangle, LoaderCircle, MoreHorizontal, Plus, Search, Volume2, VolumeX, X } from 'lucide-react';
import { DECK_FILTERS, filterDeckInputs } from '../lib/constants';
import { queuePreview, reorderInput, updateInput } from '../state/actions';
import { useStudio } from '../state/store';
import type { InputDef } from '../types';
import { InputThumbnail } from './InputThumbnail';
import { TypeIcon, typeAccent } from './inputMeta';

interface TileProps {
  input: InputDef;
  isPreview: boolean;
  isProgram: boolean;
  isSelected: boolean;
  overlayChannel: number;
  overlayActive: boolean;
  dragging: boolean;
  dragOver: boolean;
  onDragStart: (event: DragEvent<HTMLDivElement>, id: string) => void;
  onDragOver: (event: DragEvent<HTMLDivElement>, id: string) => void;
  onDrop: (event: DragEvent<HTMLDivElement>, id: string) => void;
  onDragEnd: () => void;
}

function openControl(id: string): void {
  const store = useStudio.getState();
  store.setSelectedId(id);
  store.setRightTab('control');
}

function InputTile({
  input,
  isPreview,
  isProgram,
  isSelected,
  overlayChannel,
  overlayActive,
  dragging,
  dragOver,
  onDragStart,
  onDragOver,
  onDrop,
  onDragEnd,
}: TileProps) {
  const setContextMenu = useStudio((s) => s.setContextMenu);
  const accent = typeAccent(input.type);

  return (
    <div
      className={`input-tile ${isPreview ? 'is-preview' : ''} ${isProgram ? 'is-program' : ''} ${isSelected ? 'is-selected' : ''} ${dragging ? 'is-dragging' : ''} ${dragOver ? 'is-drag-over' : ''} ${input.loadError ? 'has-error' : ''}`}
      role="button"
      tabIndex={0}
      draggable
      aria-label={`${input.name}. Click to queue in preview, double-click to edit.`}
      onClick={() => queuePreview(input.id)}
      onDoubleClick={() => openControl(input.id)}
      onKeyDown={(event) => {
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault();
          queuePreview(input.id);
        }
      }}
      onContextMenu={(event) => {
        event.preventDefault();
        setContextMenu({ x: event.clientX, y: event.clientY, inputId: input.id });
      }}
      onDragStart={(event) => onDragStart(event, input.id)}
      onDragOver={(event) => onDragOver(event, input.id)}
      onDrop={(event) => onDrop(event, input.id)}
      onDragEnd={onDragEnd}
    >
      <div className="tile-head">
        <span className="tile-type" style={{ color: accent }}>
          <TypeIcon input={input} size={12} />
        </span>
        <span className="tile-name" title={input.name}>
          {input.name}
        </span>
        {overlayChannel >= 0 && (
          <span className={`tile-ovr ${overlayActive ? 'is-active' : ''}`} title={`Assigned to Overlay ${overlayChannel + 1}`}>
            OV{overlayChannel + 1}
          </span>
        )}
        {input.hasAudio && (
          <button
            type="button"
            className={`tile-mute ${input.muted ? 'is-muted' : ''}`}
            onClick={(event) => {
              event.stopPropagation();
              updateInput(input.id, { muted: !input.muted });
            }}
            title={input.muted ? `Unmute ${input.name}` : `Mute ${input.name}`}
            aria-label={input.muted ? `Unmute ${input.name}` : `Mute ${input.name}`}
          >
            {input.muted ? <VolumeX size={12} /> : <Volume2 size={12} />}
          </button>
        )}
      </div>
      <div className="tile-screen">
        <InputThumbnail inputId={input.id} />
        <div className="tile-badges">
          {isProgram && <span className="badge badge-pgm">PGM</span>}
          {isPreview && <span className="badge badge-pvw">PVW</span>}
        </div>
        {input.loading && (
          <span className="tile-status">
            <LoaderCircle size={11} className="spin" /> Loading
          </span>
        )}
        {input.loadError && !input.loading && (
          <span className="tile-status is-error">
            <AlertTriangle size={11} /> Offline
          </span>
        )}
        <button
          type="button"
          className="tile-more"
          onClick={(event) => {
            event.stopPropagation();
            const rect = event.currentTarget.getBoundingClientRect();
            setContextMenu({ x: rect.right, y: rect.bottom + 6, inputId: input.id });
          }}
          title="Input actions"
          aria-label={`Actions for ${input.name}`}
        >
          <MoreHorizontal size={14} />
        </button>
      </div>
    </div>
  );
}

export function InputDeck() {
  const inputs = useStudio((s) => s.project.inputs);
  const previewId = useStudio((s) => s.project.previewId);
  const programId = useStudio((s) => s.project.programId);
  const selectedId = useStudio((s) => s.selectedId);
  const overlays = useStudio((s) => s.project.overlays);
  const overlayActive = useStudio((s) => s.project.overlayActive);
  const openModal = useStudio((s) => s.openModal);
  const filter = useStudio((s) => s.deckFilter);
  const setFilter = useStudio((s) => s.setDeckFilter);
  const query = useStudio((s) => s.deckQuery);
  const setQuery = useStudio((s) => s.setDeckQuery);

  const [dragId, setDragId] = useState<string | null>(null);
  const [dragOverId, setDragOverId] = useState<string | null>(null);

  const activeFilter = DECK_FILTERS.find((item) => item.id === filter) ?? DECK_FILTERS[0];
  const trimmedQuery = query.trim();
  const narrowed = filter !== 'all' || trimmedQuery.length > 0;
  const visible = useMemo(() => filterDeckInputs(inputs, filter, query), [inputs, filter, query]);
  const clearFilters = () => {
    setFilter('all');
    setQuery('');
  };

  const onDragStart = (event: DragEvent<HTMLDivElement>, id: string) => {
    event.dataTransfer.effectAllowed = 'move';
    event.dataTransfer.setData('text/plain', id);
    setDragId(id);
  };
  const onDragOver = (event: DragEvent<HTMLDivElement>, id: string) => {
    if (!dragId) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = 'move';
    if (dragOverId !== id) setDragOverId(id);
  };
  const onDrop = (event: DragEvent<HTMLDivElement>, id: string) => {
    event.preventDefault();
    const dragged = dragId ?? event.dataTransfer.getData('text/plain');
    if (dragged && dragged !== id) reorderInput(dragged, id);
    setDragId(null);
    setDragOverId(null);
  };
  const onDragEnd = () => {
    setDragId(null);
    setDragOverId(null);
  };

  return (
    <section className="input-deck panel" aria-label="Inputs">
      <header className="deck-head">
        <div className="deck-title">
          <span className="panel-eyebrow">INPUTS</span>
          <span className="strip-count">{narrowed ? `${visible.length}/${inputs.length}` : inputs.length}</span>
          <div className="deck-filters" role="group" aria-label="Filter inputs">
            {DECK_FILTERS.map((item) => (
              <button
                key={item.id}
                type="button"
                className={`filter-chip ${filter === item.id ? 'is-active' : ''}`}
                onClick={() => setFilter(item.id)}
                aria-pressed={filter === item.id}
              >
                {item.label}
              </button>
            ))}
          </div>
        </div>
        <div className="deck-tools">
          <span className="deck-hint">Click to queue · Double-click to edit · Drag to reorder</span>
          <div className="deck-search">
            <Search size={13} aria-hidden="true" />
            <input
              type="text"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Find input"
              aria-label="Find inputs"
              spellCheck={false}
            />
            {query.length > 0 && (
              <button type="button" className="deck-search-clear" onClick={() => setQuery('')} title="Clear search" aria-label="Clear input search">
                <X size={11} />
              </button>
            )}
          </div>
          <button type="button" className="icon-btn deck-add" onClick={() => openModal('add-input')} title="Add an input" aria-label="Add an input">
            <Plus size={16} />
          </button>
        </div>
      </header>

      <div className="deck-scroll">
        {visible.length === 0 ? (
          <div className="deck-empty">
            <p>
              {inputs.length === 0
                ? 'Your input deck is empty.'
                : trimmedQuery
                  ? `No inputs match “${trimmedQuery}”${filter === 'all' ? '' : ` in ${activeFilter.label}`}.`
                  : `No inputs match “${activeFilter.label}”.`}
            </p>
            {inputs.length === 0 ? (
              <button type="button" className="btn btn-accent btn-sm" onClick={() => openModal('add-input')}>
                <Plus size={14} /> Add your first input
              </button>
            ) : (
              <button type="button" className="btn btn-ghost btn-sm" onClick={clearFilters}>
                Show all inputs
              </button>
            )}
          </div>
        ) : (
          <div className="input-grid">
            {visible.map((input) => {
              const overlayChannel = overlays.indexOf(input.id);
              return (
                <InputTile
                  key={input.id}
                  input={input}
                  isPreview={input.id === previewId}
                  isProgram={input.id === programId}
                  isSelected={input.id === selectedId}
                  overlayChannel={overlayChannel}
                  overlayActive={overlayChannel >= 0 ? Boolean(overlayActive[overlayChannel]) : false}
                  dragging={dragId === input.id}
                  dragOver={dragOverId === input.id}
                  onDragStart={onDragStart}
                  onDragOver={onDragOver}
                  onDrop={onDrop}
                  onDragEnd={onDragEnd}
                />
              );
            })}
          </div>
        )}
      </div>
    </section>
  );
}
