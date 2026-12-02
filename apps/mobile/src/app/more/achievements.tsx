import React from 'react';
import { DeferredModuleView, MoreScreenShell } from '../../components/MoreScreenShell.tsx';

export default function AchievementsScreen() {
  return (
    <MoreScreenShell eyebrow="UPCOMING" title="Achievements">
      <DeferredModuleView
        moduleName="Milestones & streaks"
        summary="Achievement rules and verified completion streaks will be added after V1."
        v1AlternativeLabel="View Analytics"
        v1AlternativeRoute="/more/analytics"
      />
    </MoreScreenShell>
  );
}
