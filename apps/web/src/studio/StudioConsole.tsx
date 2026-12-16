import { useState } from "react";
import type { LiveState, MasterOverlayState, Rundown } from "@newscg/shared";
import type { CanvasBackdrop, EnlargedPadMode, UiMode } from "../uiPreferences";
import type { SettingsSection, StudioTab } from "./routing";
import { StudioHeader } from "./StudioHeader";
import { HotkeysModal } from "./HotkeysModal";
import { KontrolView } from "./kontrol/KontrolView";
import { RundownView } from "./rundown/RundownView";
import { StudioSettingsView } from "./settings/SettingsView";

export interface StudioConsoleProps {
  rundown: Rundown;
  live: LiveState;
  master: MasterOverlayState;
  activeTab: StudioTab;
  settingsSection: SettingsSection;
  activeStoryId: string | null;
  canvasBackdrop: CanvasBackdrop;
  uiMode: UiMode;
  enlargedPadMode: EnlargedPadMode;
  onSelectTab: (tab: StudioTab) => void;
  onSelectSettingsSection: (section: SettingsSection) => void;
  onStoryChange: (storyId: string | null) => void;
  onChangeCanvasBackdrop: (backdrop: CanvasBackdrop) => void;
  onChangeUiMode: (mode: UiMode) => void;
  onChangeEnlargedPadMode: (mode: EnlargedPadMode) => void;
  onBackToSessions: () => void;
  onUpdateMaster: (patch: Partial<MasterOverlayState>) => Promise<void>;
  onRefresh: () => Promise<void>;
  onLiveChange: (state: LiveState) => void;
  onCopyOutputUrl: (sessionId: string) => Promise<void>;
  onToast: (msg: string) => void;
}

export function StudioConsole({
  rundown,
  live,
  master,
  activeTab,
  settingsSection,
  activeStoryId,
  canvasBackdrop,
  uiMode,
  enlargedPadMode,
  onSelectTab,
  onSelectSettingsSection,
  onStoryChange,
  onChangeCanvasBackdrop,
  onChangeUiMode,
  onChangeEnlargedPadMode,
  onBackToSessions,
  onUpdateMaster,
  onRefresh,
  onLiveChange,
  onCopyOutputUrl,
  onToast
}: StudioConsoleProps) {
  const [helpOpen, setHelpOpen] = useState(false);

  const programTitle = rundown.title
    ? `${rundown.programName} — ${rundown.title}`
    : rundown.programName;

  return (
    <div className="sc-root">
      <StudioHeader
        programTitle={programTitle}
        activeTab={activeTab}
        onSelectTab={onSelectTab}
        onBackToSessions={onBackToSessions}
        live={live}
        master={master}
        onCopyOutputUrl={() => onCopyOutputUrl(rundown.id)}
      />

      {activeTab === "kontrol" && (
        <KontrolView
          rundown={rundown}
          live={live}
          master={master}
          canvasBackdrop={canvasBackdrop}
          enlargedPadMode={enlargedPadMode}
          onChangeEnlargedPadMode={onChangeEnlargedPadMode}
          initialStoryId={activeStoryId}
          onStoryChange={onStoryChange}
          onUpdateMaster={onUpdateMaster}
          onRefresh={onRefresh}
          onLiveChange={onLiveChange}
          onOpenRundownTab={() => onSelectTab("rundown")}
          onOpenHelp={() => setHelpOpen((o) => !o)}
          onToast={onToast}
        />
      )}

      {activeTab === "rundown" && (
        <RundownView
          rundown={rundown}
          live={live}
          master={master}
          initialStoryId={activeStoryId}
          onStoryChange={onStoryChange}
          onUpdateMaster={onUpdateMaster}
          onRefresh={onRefresh}
          onSendToPreview={(storyId) => {
            onStoryChange(storyId);
            onSelectTab("kontrol");
          }}
          onToast={onToast}
        />
      )}

      {activeTab === "settings" && (
        <StudioSettingsView
          rundown={rundown}
          live={live}
          master={master}
          section={settingsSection}
          onSelectSection={onSelectSettingsSection}
          canvasBackdrop={canvasBackdrop}
          uiMode={uiMode}
          onChangeCanvasBackdrop={onChangeCanvasBackdrop}
          onChangeUiMode={onChangeUiMode}
          onUpdateMaster={onUpdateMaster}
          onCopyOutputUrl={onCopyOutputUrl}
          onRefresh={onRefresh}
          onToast={onToast}
        />
      )}

      {helpOpen && <HotkeysModal onClose={() => setHelpOpen(false)} />}
    </div>
  );
}
