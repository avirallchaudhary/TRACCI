import React from 'react';
import { DeferredModuleView, MoreScreenShell } from '../../components/MoreScreenShell.tsx';

export default function AccountabilityScreen() {
  return (
    <MoreScreenShell eyebrow="UPCOMING" title="Accountability">
      <DeferredModuleView
        moduleName="Shared partner reviews"
        summary="Inviting accountability partners to review milestones is planned after the V1 beta."
        v1AlternativeLabel="Open Reviews"
        v1AlternativeRoute="/more/reviews"
      />
    </MoreScreenShell>
  );
}
