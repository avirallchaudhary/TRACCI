import React from 'react';
import { DeferredModuleView, MoreScreenShell } from '../../components/MoreScreenShell.tsx';

export default function NotificationsScreen() {
  return (
    <MoreScreenShell eyebrow="UPCOMING" title="Notifications">
      <DeferredModuleView
        moduleName="Deadline reminders"
        summary="Push alerts and custom deadline reminders are planned after the V1 beta."
        v1AlternativeLabel="View Schedule"
        v1AlternativeRoute="/(tabs)/schedule"
      />
    </MoreScreenShell>
  );
}
