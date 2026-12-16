import { STUDIO_HOTKEYS } from "../HotkeysModal";

export function HotkeysSettingsPanel() {
  return (
    <div className="sc-panel p-5 flex flex-col gap-4 max-w-2xl">
      <div className="border-b border-[#252b37] pb-3.5">
        <h2 className="text-[14px] font-bold text-white m-0">Pintasan Keyboard Operator</h2>
        <p className="text-[12px] text-[#8b95a5] mt-0.5 mb-0">
          Aktif otomatis di tab Kontrol saat kursor tidak berada di dalam kolom input teks.
        </p>
      </div>

      <div className="divide-y divide-[#1e2430] border border-[#252b37] rounded overflow-hidden">
        {STUDIO_HOTKEYS.map((item) => (
          <div
            key={item.key}
            className="px-3.5 py-2.5 bg-[#0e1117] flex items-center justify-between gap-4"
          >
            <div className="flex items-center gap-3">
              <span className="sc-mono text-[11px] font-bold px-2 py-0.5 rounded bg-[#1b202b] border border-[#2d3544] text-white min-w-[96px] text-center">
                {item.key}
              </span>
              <span className="text-[12.5px] text-[#e6eaf0]">{item.desc}</span>
            </div>
            <span className="text-[11px] text-[#606a7a] shrink-0">{item.group}</span>
          </div>
        ))}
      </div>
    </div>
  );
}
