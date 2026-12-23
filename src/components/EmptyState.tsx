export function EmptyState({ title, children }: { title: string; children: React.ReactNode }) {
  return <div className="empty-state"><strong>{title}</strong><span>{children}</span></div>;
}

import type React from 'react';