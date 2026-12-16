import type { LiveState, MasterOverlayState, Rundown } from "@newscg/shared";
import type { CanvasBackdrop, UiMode } from "../../uiPreferences";
import type { SettingsSection } from "../routing";
import { TemplateSettingsPanel } from "./TemplateSettingsPanel";
import { DefaultsSettingsPanel } from "./DefaultsSettingsPanel";
import { OutputSettingsPanel } from "./OutputSettingsPanel";
import { HotkeysSettingsPanel } from "./HotkeysSettingsPanel";

interface StudioSettingsViewProps {
  rundown: Rundown;
  live: LiveState;
  master: MasterOverlayState;
  section: SettingsSection;
  onSelectSection: (section: SettingsSection) => void;
  canvasBackdrop: CanvasBackdrop;
  uiMode: UiMode;
  onChangeCanvasBackdrop: (backdrop: CanvasBackdrop) => void;
  onChangeUiMode: (mode: UiMode) => void;
  onUpdateMaster: (patch: Partial<MasterOverlayState>) => Promise<void>;
  onCopyOutputUrl: (sessionId: string) => Promise<void>;
  onRefresh: () => Promise<void>;
  onToast: (msg: string) => void;
}

const SECTIONS: ReadonlyArray<{ id: SettingsSection; label: string }> = [
  { id: "template", label: "Template & Identitas" },
  { id: "defaults", label: "Default Talent & CG" },
  { id: "output", label: "Output (OBS / vMix)" },
  { id: "hotkeys", label: "Pintasan Keyboard" }
];

export function StudioSettingsView({
  rundown,
  live,
  master,
  section,
  onSelectSection,
  canvasBackdrop,
  uiMode,
  onChangeCanvasBackdrop,
  onChangeUiMode,
  onUpdateMaster,
  onCopyOutputUrl,
  onRefresh,
  onToast
}: StudioSettingsViewProps) {
  return (
    <main className="flex-1 min-h-0 overflow-y-auto p-4 bg-[#0e1117]">
      <div className="max-w-5xl mx-auto flex flex-col md:flex-row gap-4 items-start">
        {/* Left Vertical Navigation */}
        <nav
          aria-label="Kategori Pengaturan"
          className="w-full md:w-[220px] shrink-0 sc-panel p-1.5 flex md:flex-col gap-0.5 overflow-x-auto"
        >
          {SECTIONS.map((item) => {
            const active = section === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onSelectSection(item.id)}
                className={`px-3 py-2 rounded text-left text-[12.5px] font-semibold whitespace-nowrap transition-colors ${
                  active
                    ? "bg-[#1d2a44] text-white"
                    : "text-[#8b95a5] hover:text-white hover:bg-[#1b202b]"
                }`}
              >
                {item.label}
              </button>
            );
          })}
        </nav>

        {/* Right Content Panel */}
        <div className="flex-1 min-w-0 w-full">
          {section === "template" && (
            <TemplateSettingsPanel
              master={master}
              onUpdateMaster={onUpdateMaster}
              onToast={onToast}
            />
          )}
          {section === "defaults" && (
            <DefaultsSettingsPanel
              rundown={rundown}
              onRefresh={onRefresh}
              onToast={onToast}
            />
          )}
          {section === "output" && (
            <OutputSettingsPanel
              sessionId={rundown.id}
              live={live}
              master={master}
              canvasBackdrop={canvasBackdrop}
              uiMode={uiMode}
              onChangeCanvasBackdrop={onChangeCanvasBackdrop}
              onChangeUiMode={onChangeUiMode}
              onUpdateMaster={onUpdateMaster}
              onCopyOutputUrl={onCopyOutputUrl}
            />
          )}
          {section === "hotkeys" && <HotkeysSettingsPanel />}
        </div>
      </div>
    </main>
  );
}
