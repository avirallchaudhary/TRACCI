import React from 'react';
import { DeferredModuleView, MoreScreenShell } from '../../components/MoreScreenShell.tsx';

export default function DisciplineScreen() {
  return (
    <MoreScreenShell eyebrow="UPCOMING" title="Discipline Mode">
      <DeferredModuleView
        moduleName="Stricter commitment rules"
        summary="Optional strict locking and deadline enforcement rules will arrive in a future update."
        v1AlternativeLabel="Open Goals"
        v1AlternativeRoute="/(tabs)/goals"
      />
    </MoreScreenShell>
  );
}
