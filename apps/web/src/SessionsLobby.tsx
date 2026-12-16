import { useEffect, useMemo, useState } from "react";
import {
  Calendar,
  Check,
  Copy,
  ExternalLink,
  Layers,
  Plus,
  Radio,
  RefreshCw,
  Search,
  Settings,
  Trash2,
  Tv,
  X
} from "lucide-react";
import type { BroadcastTemplateId, Rundown, SessionSummary } from "@newscg/shared";
import { api, mutate } from "./api";

const TEMPLATE_META: Record<BroadcastTemplateId, { label: string; short: string }> = {
  cnn: { label: "CNN Broadcast", short: "CNN" },
  liputan7: { label: "Liputan 7", short: "LIPUTAN 7" },
  bcc: { label: "BCC News", short: "BCC NEWS" },
  "radar-berita": { label: "Radar Berita", short: "RADAR BERITA" }
};

function formatWibClock(): string {
  return new Date().toLocaleTimeString("id-ID", {
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
    timeZone: "Asia/Jakarta"
  });
}

function formatRelativeTime(iso: string): string {
  const diffSec = Math.max(0, Math.floor((Date.now() - Date.parse(iso)) / 1000));
  if (diffSec < 60) return "Baru saja";
  const mins = Math.floor(diffSec / 60);
  if (mins < 60) return `${mins} mnt lalu`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs} jam lalu`;
  const days = Math.floor(hrs / 24);
  return `${days} hari lalu`;
}

interface SessionsLobbyProps {
  rundowns: Rundown[];
  onOpenSession: (rundownId: string) => void;
  onOpenSettings: () => void;
  onRefresh: () => Promise<void>;
  onCopyOutputUrl: (rundownId: string) => Promise<void>;
  onToast: (message: string) => void;
}

export function SessionsLobby({
  rundowns,
  onOpenSession,
  onOpenSettings,
  onRefresh,
  onCopyOutputUrl,
  onToast
}: SessionsLobbyProps) {
  const [sessions, setSessions] = useState<SessionSummary[]>([]);
  const [loading, setLoading] = useState(false);
  const [clock, setClock] = useState(() => formatWibClock());
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<"all" | "onair" | "connected">("all");
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  // Create rundown dialog
  const [createOpen, setCreateOpen] = useState(false);
  const [programName, setProgramName] = useState("");
  const [title, setTitle] = useState("");
  const [scheduleDate, setScheduleDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [scheduleTime, setScheduleTime] = useState("18:00");
  const [template, setTemplate] = useState<BroadcastTemplateId>("liputan7");
  const [starterStory, setStarterStory] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState("");

  const fetchSessions = async () => {
    setLoading(true);
    try {
      const list = await api<SessionSummary[]>("/api/sessions");
      setSessions(list);
    } catch {
      // Fallback when running on local Express dev server without /api/sessions
      setSessions(
        rundowns.map((r) => ({
          sessionId: r.id,
          rundownId: r.id,
          programName: r.programName,
          title: r.title,
          broadcastTemplate: "cnn",
          isOnAir: false,
          onAirGraphicId: null,
          outputClientsCount: 0,
          storyCount: r.items.length,
          firstHeadline: r.items[0]?.graphics[0]?.draftFields?.headline || r.items[0]?.title || "",
          broadcastSchedule: r.broadcastSchedule ?? null,
          updatedAt: r.updatedAt
        }))
      );
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void fetchSessions();
  }, [rundowns]);

  useEffect(() => {
    const id = setInterval(() => setClock(formatWibClock()), 1000);
    return () => clearInterval(id);
  }, []);

  const visibleSessions = useMemo(() => {
    const q = query.trim().toLowerCase();
    return sessions.filter((s) => {
      if (filter === "onair" && !s.isOnAir) return false;
      if (filter === "connected" && s.outputClientsCount === 0) return false;
      if (!q) return true;
      return (
        s.programName.toLowerCase().includes(q) ||
        s.title.toLowerCase().includes(q) ||
        s.sessionId.toLowerCase().includes(q) ||
        s.firstHeadline.toLowerCase().includes(q)
      );
    });
  }, [sessions, query, filter]);

  const totalOnAir = sessions.filter((s) => s.isOnAir).length;
  const totalOutputs = sessions.reduce((acc, s) => acc + s.outputClientsCount, 0);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!programName.trim()) {
      setFormError("Nama program wajib diisi.");
      return;
    }
    setFormError("");
    setSubmitting(true);
    try {
      const created = await mutate<Rundown>("/api/rundowns", "POST", {
        programName: programName.trim(),
        title: title.trim() || "Edisi Siaran",
        broadcastSchedule: scheduleDate
          ? { date: scheduleDate, time: scheduleTime || "18:00", timezone: "WIB" }
          : null,
        items: starterStory
          ? [
              {
                slug: "HL-01",
                title: "Berita Pembuka",
                format: "PKG",
                cgRequired: true,
                estimatedDurationSeconds: 90,
                sortOrder: 0,
                graphics: [
                  {
                    templateType: "HEADLINE",
                    sortOrder: 0,
                    draftFields: {
                      headline: `${programName.trim().toUpperCase()} — SIARAN LANGSUNG`,
                      subline: title.trim() || "Laporan Utama Hari Ini",
                      kicker: "UTAMA",
                      showKicker: "true",
                      location: "JAKARTA",
                      showLocation: "true",
                      layoutStyle: "sub"
                    }
                  }
                ]
              }
            ]
          : []
      });
      // Seed the isolated session's template immediately without affecting other sessions
      await api(`/api/live/master?session=${encodeURIComponent(created.id)}`, {
        method: "PATCH",
        body: JSON.stringify({ broadcastTemplate: template })
      }).catch(() => {});
      await onRefresh();
      setCreateOpen(false);
      onOpenSession(created.id);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : "Gagal membuat rundown baru.");
    } finally {
      setSubmitting(false);
    }
  };

  const handleDelete = async (id: string) => {
    try {
      await mutate(`/api/rundowns/${encodeURIComponent(id)}`, "DELETE");
      setConfirmDeleteId(null);
      await onRefresh();
      await fetchSessions();
      onToast("Sesi rundown dihapus.");
    } catch (err) {
      onToast(err instanceof Error ? err.message : "Gagal menghapus rundown.");
    }
  };

  return (
    <div className="sc-lobby">
      {/* Compact Broadcast Master Control Header */}
      <header className="h-12 bg-[#101319] border-b border-white/10 px-4 sm:px-6 flex items-center justify-between gap-4 shrink-0">
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-7 h-7 bg-[#DC2626] text-white font-black italic text-[17px] grid place-items-center tracking-tighter shrink-0">
            N
          </div>
          <div className="flex items-center gap-2 min-w-0">
            <span className="font-bold text-[14px] tracking-tight text-white">NewsCG</span>
            <span className="text-white/20">/</span>
            <span className="text-[12px] text-[#94A3B8] truncate">Pemilihan Sesi Rundown</span>
          </div>
        </div>

        <div className="flex items-center gap-2.5 shrink-0">
          <span className="sc-mono text-[12.5px] font-semibold text-[#CBD5E1] hidden sm:inline">
            {clock} <span className="text-[#64748B] text-[10.5px]">WIB</span>
          </span>

          <button
            type="button"
            onClick={onOpenSettings}
            className="h-8 px-2.5 rounded bg-[#161A23] hover:bg-[#1E2430] border border-white/10 text-[#CBD5E1] hover:text-white text-[12px] font-medium inline-flex items-center gap-1.5 transition-colors"
            title="Pengaturan Tampilan & Default Siaran"
          >
            <Settings size={13} />
            <span className="hidden sm:inline">Pengaturan</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setProgramName("");
              setTitle("");
              setFormError("");
              setCreateOpen(true);
            }}
            className="h-8 px-3.5 rounded bg-[#E5E7EB] hover:bg-white text-[#0A0C10] font-bold text-[12px] inline-flex items-center gap-1.5 transition-colors"
          >
            <Plus size={14} strokeWidth={2.5} />
            <span>Buat Rundown</span>
          </button>
        </div>
      </header>

      <main className="flex-1 w-full max-w-6xl mx-auto px-4 sm:px-6 py-6 flex flex-col gap-5">
        {/* Title + Compact Broadcast Telemetry Bar */}
        <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 pb-4 border-b border-white/[0.07]">
          <div>
            <div className="text-[10.5px] font-bold tracking-[0.14em] uppercase text-[#64748B] mb-1">
              MASTER CONTROL · ISOLATED SESSIONS
            </div>
            <h1 className="text-[22px] font-bold tracking-tight text-white m-0">
              Pilih Sesi Siaran
            </h1>
            <p className="text-[12.5px] text-[#8B95A5] mt-1 m-0">
              Setiap rundown berjalan sebagai sesi mandiri dengan URL Output OBS/vMix terpisah tanpa saling mengganggu.
            </p>
          </div>

          <div className="flex items-center gap-5 shrink-0">
            <div className="flex flex-col">
              <span className="text-[10px] uppercase tracking-wider text-[#64748B] font-semibold">Total Sesi</span>
              <span className="sc-mono text-[18px] font-bold text-white leading-tight">{sessions.length}</span>
            </div>
            <div className="w-px h-7 bg-white/10" />
            <div className="flex flex-col">
              <span className="text-[10px] uppercase tracking-wider text-[#64748B] font-semibold">On Air</span>
              <span className={`sc-mono text-[18px] font-bold leading-tight ${totalOnAir > 0 ? "text-[#EF4444]" : "text-[#64748B]"}`}>
                {totalOnAir}
              </span>
            </div>
            <div className="w-px h-7 bg-white/10" />
            <div className="flex flex-col">
              <span className="text-[10px] uppercase tracking-wider text-[#64748B] font-semibold">Output Aktif</span>
              <span className={`sc-mono text-[18px] font-bold leading-tight ${totalOutputs > 0 ? "text-[#22C55E]" : "text-[#64748B]"}`}>
                {totalOutputs}
              </span>
            </div>
          </div>
        </div>

        {/* Filter & Search Bar */}
        <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3">
          <div className="inline-flex items-center bg-[#11141B] border border-white/10 rounded p-0.5 self-start">
            {(
              [
                ["all", `Semua (${sessions.length})`],
                ["onair", `On Air (${totalOnAir})`],
                ["connected", `Output Terhubung`]
              ] as const
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                onClick={() => setFilter(id)}
                className={`h-7 px-3 rounded text-[12px] font-semibold transition-colors ${
                  filter === id
                    ? "bg-[#232936] text-white"
                    : "text-[#8B95A5] hover:text-white"
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-2">
            <div className="relative flex-1 sm:w-72">
              <Search size={14} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-[#64748B] pointer-events-none" />
              <input
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Cari program, edisi, atau headline..."
                className="sc-input !h-8 !pl-8 !py-0 !text-[12.5px]"
              />
            </div>
            <button
              type="button"
              onClick={() => {
                void onRefresh();
                void fetchSessions();
              }}
              title="Segarkan daftar sesi"
              className="h-8 w-8 rounded bg-[#11141B] hover:bg-[#1A1F2B] border border-white/10 text-[#94A3B8] hover:text-white inline-flex items-center justify-center shrink-0 transition-colors"
            >
              <RefreshCw size={13} className={loading ? "animate-spin" : ""} />
            </button>
          </div>
        </div>

        {/* Sessions Grid */}
        {visibleSessions.length === 0 ? (
          <div className="sc-panel px-6 py-14 text-center flex flex-col items-center gap-3">
            <Layers size={24} className="text-[#475569]" />
            <div className="text-[14.5px] font-semibold text-white">
              {query.trim() || filter !== "all" ? "Tidak ada sesi yang cocok" : "Belum ada sesi rundown"}
            </div>
            <p className="text-[12.5px] text-[#8B95A5] max-w-md m-0">
              {query.trim() || filter !== "all"
                ? "Ubah kata kunci pencarian atau reset filter untuk melihat semua rundown."
                : "Buat rundown siaran pertama untuk mulai mengoperasikan Preview, Program, dan Output OBS/vMix."}
            </p>
            <button
              type="button"
              onClick={() => setCreateOpen(true)}
              className="mt-1 h-8 px-4 rounded bg-[#E5E7EB] hover:bg-white text-[#0A0C10] font-bold text-[12px] inline-flex items-center gap-1.5"
            >
              <Plus size={14} />
              <span>Buat Rundown Baru</span>
            </button>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {visibleSessions.map((s) => {
              const tpl = TEMPLATE_META[s.broadcastTemplate] ?? TEMPLATE_META.cnn;
              const outputHref = `/output?session=${encodeURIComponent(s.sessionId)}`;
              const isConfirming = confirmDeleteId === s.sessionId;
              const isCopied = copiedId === s.sessionId;

              return (
                <article
                  key={s.sessionId}
                  className={`sc-session-card flex flex-col justify-between ${
                    s.isOnAir ? "is-on-air" : ""
                  } ${s.outputClientsCount > 0 ? "is-connected" : ""}`}
                >
                  <div className="sc-session-tally" />

                  <div className="p-4 pl-5 flex flex-col gap-2.5">
                    {/* Top row: Tally + Template + Session ID */}
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2 min-w-0">
                        <span
                          className={`sc-mono text-[10px] font-bold tracking-wider uppercase px-1.5 py-0.5 rounded ${
                            s.isOnAir
                              ? "bg-[#DC2626] text-white"
                              : "bg-white/[0.06] text-[#94A3B8]"
                          }`}
                        >
                          {s.isOnAir ? "ON AIR" : "STANDBY"}
                        </span>
                        <span className="sc-mono text-[10.5px] font-semibold text-[#CBD5E1] px-1.5 py-0.5 rounded bg-white/[0.04] border border-white/[0.07]">
                          {tpl.short}
                        </span>
                        {s.outputClientsCount > 0 && (
                          <span className="sc-mono text-[10.5px] font-semibold text-[#22C55E] inline-flex items-center gap-1">
                            <Radio size={11} />
                            {s.outputClientsCount} Output
                          </span>
                        )}
                      </div>
                      <span className="sc-mono text-[10.5px] text-[#64748B] shrink-0">
                        #{s.sessionId}
                      </span>
                    </div>

                    {/* Program & Title */}
                    <button
                      type="button"
                      onClick={() => onOpenSession(s.sessionId)}
                      className="text-left bg-transparent border-0 p-0 group"
                    >
                      <div className="text-[15px] font-bold text-white group-hover:text-[#F8FAFC] truncate">
                        {s.programName}
                      </div>
                      <div className="text-[12.5px] text-[#94A3B8] truncate">
                        {s.title}
                      </div>
                      {s.firstHeadline && (
                        <div className="text-[11.5px] text-[#64748B] truncate mt-1">
                          {s.firstHeadline}
                        </div>
                      )}
                    </button>

                    {/* Schedule & Counts */}
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-[#64748B] pt-1">
                      <span className="sc-mono text-[#94A3B8]">{s.storyCount} berita</span>
                      {s.broadcastSchedule?.date && (
                        <span className="inline-flex items-center gap-1 sc-mono">
                          <Calendar size={11} />
                          {s.broadcastSchedule.date}
                          {s.broadcastSchedule.time ? ` · ${s.broadcastSchedule.time} ${s.broadcastSchedule.timezone || "WIB"}` : ""}
                        </span>
                      )}
                      <span>Diperbarui {formatRelativeTime(s.updatedAt)}</span>
                    </div>
                  </div>

                  {/* Action Footer */}
                  <div className="px-4 pl-5 py-2.5 bg-[#0D1016] border-t border-white/[0.06] flex items-center justify-between gap-2">
                    <button
                      type="button"
                      onClick={() => onOpenSession(s.sessionId)}
                      className="h-8 px-3.5 rounded bg-[#E5E7EB] hover:bg-white text-[#0A0C10] font-bold text-[12px] transition-colors"
                    >
                      Masuk Konsol
                    </button>

                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={async () => {
                          await onCopyOutputUrl(s.sessionId);
                          setCopiedId(s.sessionId);
                          setTimeout(() => setCopiedId((prev) => (prev === s.sessionId ? null : prev)), 1800);
                        }}
                        title="Salin URL Browser Source OBS/vMix untuk sesi ini"
                        className="h-8 px-2.5 rounded bg-[#161A23] hover:bg-[#1E2430] border border-white/10 text-[#CBD5E1] hover:text-white text-[11.5px] font-medium inline-flex items-center gap-1.5 transition-colors"
                      >
                        {isCopied ? <Check size={12} className="text-[#22C55E]" /> : <Copy size={12} />}
                        <span>{isCopied ? "Disalin" : "URL Output"}</span>
                      </button>

                      <a
                        href={outputHref}
                        target="_blank"
                        rel="noreferrer"
                        title="Buka jendela Output sesi ini"
                        className="h-8 w-8 rounded bg-[#161A23] hover:bg-[#1E2430] border border-white/10 text-[#CBD5E1] hover:text-white inline-flex items-center justify-center no-underline transition-colors"
                      >
                        <ExternalLink size={12} />
                      </a>

                      {isConfirming ? (
                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => void handleDelete(s.sessionId)}
                            className="h-8 px-2.5 rounded bg-[#DC2626] hover:bg-[#B91C1C] text-white text-[11.5px] font-bold"
                          >
                            Hapus
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(null)}
                            className="h-8 px-2 rounded bg-[#161A23] text-[#94A3B8] text-[11.5px]"
                          >
                            Batal
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(s.sessionId)}
                          title="Hapus sesi rundown"
                          className="h-8 w-8 rounded bg-transparent hover:bg-[#2A1416] text-[#64748B] hover:text-[#F87171] inline-flex items-center justify-center transition-colors"
                        >
                          <Trash2 size={13} />
                        </button>
                      )}
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </main>

      {/* Create Rundown Dialog */}
      {createOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Buat Rundown Baru"
          onClick={() => setCreateOpen(false)}
          className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4"
        >
          <form
            onSubmit={handleCreate}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-lg bg-[#11141B] border border-white/15 rounded-md overflow-hidden"
          >
            <div className="px-5 py-3.5 border-b border-white/10 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Tv size={15} className="text-[#94A3B8]" />
                <h2 className="text-[14.5px] font-bold text-white m-0">Buat Sesi Rundown Baru</h2>
              </div>
              <button
                type="button"
                onClick={() => setCreateOpen(false)}
                className="w-7 h-7 rounded hover:bg-white/10 text-[#94A3B8] hover:text-white inline-flex items-center justify-center"
              >
                <X size={15} />
              </button>
            </div>

            <div className="p-5 flex flex-col gap-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-semibold uppercase tracking-wider text-[#94A3B8] mb-1">
                    Nama Program *
                  </label>
                  <input
                    autoFocus
                    type="text"
                    value={programName}
                    onChange={(e) => setProgramName(e.target.value)}
                    placeholder="Contoh: BULETIN MALAM"
                    className="sc-input"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold uppercase tracking-wider text-[#94A3B8] mb-1">
                    Edisi / Judul
                  </label>
                  <input
                    type="text"
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    placeholder="Contoh: Edisi Utama 18:00"
                    className="sc-input"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-semibold uppercase tracking-wider text-[#94A3B8] mb-1">
                    Tanggal Siaran
                  </label>
                  <input
                    type="date"
                    value={scheduleDate}
                    onChange={(e) => setScheduleDate(e.target.value)}
                    className="sc-input sc-mono"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold uppercase tracking-wider text-[#94A3B8] mb-1">
                    Jam Tayang (WIB)
                  </label>
                  <input
                    type="time"
                    value={scheduleTime}
                    onChange={(e) => setScheduleTime(e.target.value)}
                    className="sc-input sc-mono"
                  />
                </div>
              </div>

              <div>
                <div className="text-[11px] font-semibold uppercase tracking-wider text-[#94A3B8] mb-1.5">
                  Template Grafis Sesi Ini
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                  {(["liputan7", "cnn", "bcc", "radar-berita"] as BroadcastTemplateId[]).map((tplId) => {
                    const active = template === tplId;
                    return (
                      <button
                        key={tplId}
                        type="button"
                        onClick={() => setTemplate(tplId)}
                        className={`px-2.5 py-2 rounded border text-left transition-colors ${
                          active
                            ? "bg-[#1D2432] border-white/60 text-white"
                            : "bg-[#0B0D12] border-white/10 text-[#94A3B8] hover:text-white"
                        }`}
                      >
                        <div className="font-bold text-[11.5px] truncate">{TEMPLATE_META[tplId].short}</div>
                      </button>
                    );
                  })}
                </div>
              </div>

              <label className="flex items-center gap-2 text-[12.5px] text-[#CBD5E1] cursor-pointer">
                <input
                  type="checkbox"
                  checked={starterStory}
                  onChange={(e) => setStarterStory(e.target.checked)}
                />
                <span>Buat 1 berita pembuka otomatis agar langsung siap tayang</span>
              </label>

              {formError && <div className="text-[12px] text-[#F87171] font-medium">{formError}</div>}
            </div>

            <div className="px-5 py-3 bg-[#0D1016] border-t border-white/10 flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setCreateOpen(false)}
                className="h-8 px-3.5 rounded bg-[#1A1F2B] hover:bg-[#242B3A] text-[#CBD5E1] text-[12px] font-semibold"
              >
                Batal
              </button>
              <button
                type="submit"
                disabled={submitting}
                className="h-8 px-4 rounded bg-[#E5E7EB] hover:bg-white text-[#0A0C10] text-[12px] font-bold"
              >
                {submitting ? "Membuat..." : "Buat & Masuk Konsol"}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
