import { useEffect, useState } from "react";
import { Save } from "lucide-react";
import type {
  HeadlineDefaults,
  NewsAnchorDefaults,
  ReporterDefaults,
  Rundown
} from "@newscg/shared";
import {
  defaultHeadlineDefaults,
  defaultNewsAnchorDefaults,
  defaultReporterDefaults
} from "@newscg/shared";
import { api, mutate } from "../../api";

interface DefaultsSettingsPanelProps {
  rundown: Rundown;
  onRefresh: () => Promise<void>;
  onToast: (msg: string) => void;
}

export function DefaultsSettingsPanel({
  rundown,
  onRefresh,
  onToast
}: DefaultsSettingsPanelProps) {
  const [headline, setHeadline] = useState<HeadlineDefaults>(defaultHeadlineDefaults);
  const [anchor, setAnchor] = useState<NewsAnchorDefaults>(
    rundown.newsAnchor ?? defaultNewsAnchorDefaults
  );
  const [reporter, setReporter] = useState<ReporterDefaults>(
    rundown.reporter ?? defaultReporterDefaults
  );
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let active = true;
    Promise.all([
      api<HeadlineDefaults>("/api/settings/headline-defaults").catch(
        () => defaultHeadlineDefaults
      ),
      api<NewsAnchorDefaults>("/api/settings/news-anchor-defaults").catch(
        () => defaultNewsAnchorDefaults
      ),
      api<ReporterDefaults>("/api/settings/reporter-defaults").catch(
        () => defaultReporterDefaults
      )
    ]).then(([h, a, r]) => {
      if (!active) return;
      setHeadline(h);
      setAnchor(rundown.newsAnchor ?? a);
      setReporter(rundown.reporter ?? r);
    });
    return () => {
      active = false;
    };
  }, [rundown.id]);

  const handleSaveAll = async () => {
    setSaving(true);
    try {
      await Promise.all([
        mutate("/api/settings/headline-defaults", "PATCH", headline),
        mutate("/api/settings/news-anchor-defaults", "PATCH", anchor),
        mutate("/api/settings/reporter-defaults", "PATCH", reporter),
        mutate(`/api/rundowns/${encodeURIComponent(rundown.id)}`, "PATCH", {
          newsAnchor: anchor,
          reporter
        })
      ]);
      await onRefresh();
      onToast("Default News Anchor, Reporter, dan Headline tersimpan.");
    } catch (err) {
      onToast(err instanceof Error ? err.message : "Gagal menyimpan default.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="sc-panel p-5 flex flex-col gap-5 max-w-2xl">
      <div className="flex items-start justify-between gap-4 border-b border-[#252b37] pb-3.5">
        <div>
          <h2 className="text-[14px] font-bold text-white m-0">Default Talent & CG</h2>
          <p className="text-[12px] text-[#8b95a5] mt-0.5 mb-0">
            Data preset untuk tombol cepat Anchor (P), Reporter (O), dan Headline baru.
          </p>
        </div>
        <button
          type="button"
          disabled={saving}
          onClick={() => void handleSaveAll()}
          className="h-8 px-3.5 rounded bg-[#2563eb] hover:bg-[#1d4ed8] text-white font-semibold text-[12px] inline-flex items-center gap-1.5 shrink-0 transition-colors"
        >
          <Save size={13} />
          <span>{saving ? "Menyimpan..." : "Simpan"}</span>
        </button>
      </div>

      {/* News Anchor */}
      <div className="flex flex-col gap-2">
        <span className="text-[12px] font-bold text-white">News Anchor (Hotkey P)</span>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className="block text-[11px] text-[#8b95a5] mb-1">Nama Anchor</label>
            <input
              value={anchor.name}
              onChange={(e) => setAnchor((a) => ({ ...a, name: e.target.value }))}
              placeholder="Nama pembawa berita"
              className="sc-input"
            />
          </div>
          <div>
            <label className="block text-[11px] text-[#8b95a5] mb-1">Jabatan</label>
            <input
              value={anchor.role}
              onChange={(e) => setAnchor((a) => ({ ...a, role: e.target.value }))}
              placeholder="News Anchor"
              className="sc-input"
            />
          </div>
        </div>
      </div>

      {/* Field Reporter */}
      <div className="border-t border-[#252b37] pt-4 flex flex-col gap-2">
        <span className="text-[12px] font-bold text-white">
          Reporter Lapangan (Hotkey O)
        </span>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div>
            <label className="block text-[11px] text-[#8b95a5] mb-1">Nama Reporter</label>
            <input
              value={reporter.name}
              onChange={(e) => setReporter((r) => ({ ...r, name: e.target.value }))}
              placeholder="Nama reporter"
              className="sc-input"
            />
          </div>
          <div>
            <label className="block text-[11px] text-[#8b95a5] mb-1">Jabatan</label>
            <input
              value={reporter.role}
              onChange={(e) => setReporter((r) => ({ ...r, role: e.target.value }))}
              placeholder="Reporter Lapangan"
              className="sc-input"
            />
          </div>
          <div>
            <label className="block text-[11px] text-[#8b95a5] mb-1">Lokasi Liputan</label>
            <input
              value={reporter.location}
              onChange={(e) => setReporter((r) => ({ ...r, location: e.target.value }))}
              placeholder="Jakarta Selatan"
              className="sc-input"
            />
          </div>
        </div>
      </div>

      {/* Headline Defaults */}
      <div className="border-t border-[#252b37] pt-4 flex flex-col gap-2">
        <span className="text-[12px] font-bold text-white">Template Awal Headline</span>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div className="sm:col-span-2">
            <label className="block text-[11px] text-[#8b95a5] mb-1">Headline Bawaan</label>
            <input
              value={headline.headline}
              onChange={(e) => setHeadline((h) => ({ ...h, headline: e.target.value }))}
              className="sc-input"
            />
          </div>
          <div>
            <label className="block text-[11px] text-[#8b95a5] mb-1">Lokasi Bawaan</label>
            <input
              value={headline.location}
              onChange={(e) => setHeadline((h) => ({ ...h, location: e.target.value }))}
              className="sc-input"
            />
          </div>
          <div>
            <label className="block text-[11px] text-[#8b95a5] mb-1">Topik / Kicker Bawaan</label>
            <input
              value={headline.kicker}
              onChange={(e) => setHeadline((h) => ({ ...h, kicker: e.target.value }))}
              className="sc-input"
            />
          </div>
        </div>
      </div>
    </div>
  );
}
