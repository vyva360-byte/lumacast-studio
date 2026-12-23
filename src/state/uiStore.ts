import { create } from 'zustand';

export type InputFilter = 'all' | 'live' | 'media' | 'graphics' | 'scenes';

interface UiState {
  inputFilter: InputFilter;
  inputQuery: string;
  setInputFilter: (filter: InputFilter) => void;
  setInputQuery: (query: string) => void;
}

export const useUiStore = create<UiState>((set) => ({
  inputFilter: 'all',
  inputQuery: '',
  setInputFilter: (inputFilter) => set({ inputFilter }),
  setInputQuery: (inputQuery) => set({ inputQuery }),
}));