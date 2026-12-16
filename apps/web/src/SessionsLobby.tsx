import { useEffect, useMemo, useState } from "react";
import {
  Check,
  Copy,
  ExternalLink,
  Plus,
  RefreshCw,
  Search,
  Settings,
  Trash2,
  X
} from "lucide-react";
import type { BroadcastTemplateId, Rundown, SessionSummary } from "@newscg/shared";
import { api, mutate } from "./api";

const TEMPLATE_LABEL: Record<BroadcastTemplateId, string> = {
  cnn: "CNN",
  liputan7: "Liputan 7",
  bcc: "BCC News",
  "radar-berita": "Radar Berita"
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
  return `${Math.floor(hrs / 24)} hari lalu`;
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
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const [createOpen, setCreateOpen] = useState(false);
  const [programName, setProgramName] = useState("");
  const [title, setTitle] = useState("");
  const [scheduleDate, setScheduleDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [scheduleTime, setScheduleTime] = useState("18:00");
  const [template, setTemplate] = useState<BroadcastTemplateId>("liputan7");
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState("");

  const fetchSessions = async () => {
    setLoading(true);
    try {
      const list = await api<SessionSummary[]>("/api/sessions");
      setSessions(list);
    } catch {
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
    if (!q) return sessions;
    return sessions.filter(
      (s) =>
        s.programName.toLowerCase().includes(q) ||
        s.title.toLowerCase().includes(q) ||
        s.sessionId.toLowerCase().includes(q) ||
        s.firstHeadline.toLowerCase().includes(q)
    );
  }, [sessions, query]);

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
        items: [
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
      });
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
      {/* Clean vMix-style Header */}
      <header className="h-11 bg-[#191C22] border-b border-[#292E38] px-4 flex items-center justify-between gap-3 shrink-0">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-6 h-6 bg-[#DC2626] text-white font-black italic text-[14px] grid place-items-center shrink-0">
            N
          </div>
          <span className="font-bold text-[14px] text-white">NewsCG</span>
          <span className="text-[#4B5563]">/</span>
          <span className="text-[12.5px] text-[#9CA3AF] truncate">Pilih Rundown</span>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <span className="sc-mono text-[12px] text-[#9CA3AF] hidden sm:inline">{clock} WIB</span>
          <button
            type="button"
            onClick={onOpenSettings}
            className="h-7 px-2.5 rounded bg-[#232730] hover:bg-[#2C323E] border border-[#323846] text-[#D1D5DB] hover:text-white text-[12px] font-medium inline-flex items-center gap-1.5"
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
            className="h-7 px-3 rounded bg-[#16A34A] hover:bg-[#15803D] text-white font-semibold text-[12px] inline-flex items-center gap-1"
          >
            <Plus size={14} />
            <span>Buat Rundown</span>
          </button>
        </div>
      </header>

      <main className="flex-1 w-full max-w-4xl mx-auto px-4 py-6 flex flex-col gap-4">
        {/* Compact Title + Search */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h1 className="text-[18px] font-bold text-white m-0">Daftar Sesi Rundown</h1>
            <p className="text-[12px] text-[#8B95A5] mt-0.5 m-0">
              1 rundown = 1 sesi mandiri dengan URL Output OBS/vMix terpisah.
            </p>
          </div>

          <div className="flex items-center gap-1.5">
            <div className="relative flex-1 sm:w-60">
              <Search size={13} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-[#6B7280] pointer-events-none" />
              <input
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Cari rundown..."
                className="sc-input !h-8 !pl-8 !py-0 !text-[12.5px]"
              />
            </div>
            <button
              type="button"
              onClick={() => {
                void onRefresh();
                void fetchSessions();
              }}
              title="Segarkan"
              className="h-8 w-8 rounded bg-[#191C22] hover:bg-[#232730] border border-[#2D3340] text-[#9CA3AF] hover:text-white inline-flex items-center justify-center shrink-0"
            >
              <RefreshCw size={13} className={loading ? "animate-spin" : ""} />
            </button>
          </div>
        </div>

        {/* Clean Broadcast List */}
        <section className="sc-panel overflow-hidden">
          {visibleSessions.length === 0 ? (
            <div className="px-6 py-12 text-center flex flex-col items-center gap-2.5">
              <div className="text-[14px] font-semibold text-white">
                {query.trim() ? "Rundown tidak ditemukan" : "Belum ada rundown"}
              </div>
              <button
                type="button"
                onClick={() => setCreateOpen(true)}
                className="h-8 px-3.5 rounded bg-[#16A34A] hover:bg-[#15803D] text-white font-semibold text-[12px] inline-flex items-center gap-1.5"
              >
                <Plus size={14} />
                <span>Buat Rundown Pertama</span>
              </button>
            </div>
          ) : (
            <div className="divide-y divide-[#252A34]">
              {visibleSessions.map((s) => {
                const outputHref = `/output?session=${encodeURIComponent(s.sessionId)}`;
                const isConfirming = confirmDeleteId === s.sessionId;
                const isCopied = copiedId === s.sessionId;

                return (
                  <div
                    key={s.sessionId}
                    className="px-4 py-3 hover:bg-[#1F232B] transition-colors flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                  >
                    <button
                      type="button"
                      onClick={() => onOpenSession(s.sessionId)}
                      className="flex-1 min-w-0 text-left bg-transparent border-0 p-0 flex items-start gap-3"
                    >
                      <span
                        className={`mt-1.5 w-2 h-2 rounded-full shrink-0 ${
                          s.isOnAir
                            ? "bg-[#DC2626]"
                            : s.outputClientsCount > 0
                              ? "bg-[#16A34A]"
                              : "bg-[#4B5563]"
                        }`}
                      />
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2 min-w-0">
                          <span className="font-bold text-[14px] text-white truncate">
                            {s.programName}
                          </span>
                          <span className="text-[12.5px] text-[#9CA3AF] truncate">
                            — {s.title}
                          </span>
                          {s.isOnAir && (
                            <span className="sc-mono text-[10px] font-bold px-1.5 py-0.5 rounded bg-[#DC2626] text-white shrink-0">
                              ON AIR
                            </span>
                          )}
                        </div>
                        <div className="flex flex-wrap items-center gap-x-2 text-[11.5px] text-[#6B7280] mt-0.5">
                          <span className="text-[#CBD5E1]">{TEMPLATE_LABEL[s.broadcastTemplate] ?? s.broadcastTemplate}</span>
                          <span>·</span>
                          <span className="sc-mono">{s.storyCount} berita</span>
                          {s.outputClientsCount > 0 && (
                            <>
                              <span>·</span>
                              <span className="text-[#22C55E] sc-mono">{s.outputClientsCount} output</span>
                            </>
                          )}
                          <span>·</span>
                          <span>{formatRelativeTime(s.updatedAt)}</span>
                        </div>
                      </div>
                    </button>

                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => onOpenSession(s.sessionId)}
                        className="h-8 px-3.5 rounded bg-[#2563EB] hover:bg-[#1D4ED8] text-white font-semibold text-[12px]"
                      >
                        Buka
                      </button>

                      <button
                        type="button"
                        onClick={async () => {
                          await onCopyOutputUrl(s.sessionId);
                          setCopiedId(s.sessionId);
                          setTimeout(() => setCopiedId((prev) => (prev === s.sessionId ? null : prev)), 1500);
                        }}
                        title="Salin URL Output OBS/vMix sesi ini"
                        className="h-8 px-2.5 rounded bg-[#232730] hover:bg-[#2D3340] border border-[#323846] text-[#D1D5DB] hover:text-white text-[11.5px] inline-flex items-center gap-1.5"
                      >
                        {isCopied ? <Check size={12} className="text-[#22C55E]" /> : <Copy size={12} />}
                        <span>{isCopied ? "Disalin" : "URL"}</span>
                      </button>

                      <a
                        href={outputHref}
                        target="_blank"
                        rel="noreferrer"
                        title="Buka Output di tab baru"
                        className="h-8 w-8 rounded bg-[#232730] hover:bg-[#2D3340] border border-[#323846] text-[#D1D5DB] hover:text-white inline-flex items-center justify-center no-underline"
                      >
                        <ExternalLink size={12} />
                      </a>

                      {isConfirming ? (
                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => void handleDelete(s.sessionId)}
                            className="h-8 px-2.5 rounded bg-[#DC2626] hover:bg-[#B91C1C] text-white text-[11.5px] font-semibold"
                          >
                            Hapus
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(null)}
                            className="h-8 px-2 rounded bg-[#232730] text-[#9CA3AF] text-[11.5px]"
                          >
                            Batal
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(s.sessionId)}
                          title="Hapus sesi"
                          className="h-8 w-8 rounded hover:bg-[#2C1417] text-[#6B7280] hover:text-[#F87171] inline-flex items-center justify-center"
                        >
                          <Trash2 size={13} />
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      </main>

      {/* Clean Create Rundown Modal */}
      {createOpen && (
        <div
          role="dialog"
          aria-modal="true"
          onClick={() => setCreateOpen(false)}
          className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4"
        >
          <form
            onSubmit={handleCreate}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md bg-[#191C22] border border-[#323846] rounded overflow-hidden"
          >
            <div className="px-4 py-3 border-b border-[#292E38] flex items-center justify-between">
              <h2 className="text-[14px] font-bold text-white m-0">Buat Rundown Baru</h2>
              <button
                type="button"
                onClick={() => setCreateOpen(false)}
                className="w-7 h-7 rounded hover:bg-[#232730] text-[#9CA3AF] hover:text-white inline-flex items-center justify-center"
              >
                <X size={15} />
              </button>
            </div>

            <div className="p-4 flex flex-col gap-3">
              <div>
                <label className="block text-[11.5px] font-semibold text-[#D1D5DB] mb-1">Nama Program *</label>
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
                <label className="block text-[11.5px] font-semibold text-[#D1D5DB] mb-1">Edisi / Judul</label>
                <input
                  type="text"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="Contoh: Edisi 18:00 WIB"
                  className="sc-input"
                />
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="block text-[11.5px] font-semibold text-[#D1D5DB] mb-1">Tanggal</label>
                  <input type="date" value={scheduleDate} onChange={(e) => setScheduleDate(e.target.value)} className="sc-input sc-mono" />
                </div>
                <div>
                  <label className="block text-[11.5px] font-semibold text-[#D1D5DB] mb-1">Jam (WIB)</label>
                  <input type="time" value={scheduleTime} onChange={(e) => setScheduleTime(e.target.value)} className="sc-input sc-mono" />
                </div>
              </div>

              <div>
                <div className="text-[11.5px] font-semibold text-[#D1D5DB] mb-1">Template Grafis</div>
                <div className="grid grid-cols-2 gap-1.5">
                  {(["liputan7", "cnn", "bcc", "radar-berita"] as BroadcastTemplateId[]).map((tplId) => (
                    <button
                      key={tplId}
                      type="button"
                      onClick={() => setTemplate(tplId)}
                      className={`h-8 px-2.5 rounded border text-[12px] font-semibold text-left ${
                        template === tplId
                          ? "bg-[#1D2B45] border-[#3B82F6] text-white"
                          : "bg-[#101217] border-[#2D3340] text-[#9CA3AF] hover:text-white"
                      }`}
                    >
                      {TEMPLATE_LABEL[tplId]}
                    </button>
                  ))}
                </div>
              </div>

              {formError && <div className="text-[12px] text-[#F87171]">{formError}</div>}
            </div>

            <div className="px-4 py-2.5 bg-[#121418] border-t border-[#292E38] flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setCreateOpen(false)}
                className="h-8 px-3 rounded bg-[#232730] hover:bg-[#2D3340] text-[#D1D5DB] text-[12px] font-semibold"
              >
                Batal
              </button>
              <button
                type="submit"
                disabled={submitting}
                className="h-8 px-4 rounded bg-[#16A34A] hover:bg-[#15803D] text-white text-[12px] font-semibold"
              >
                {submitting ? "Membuat..." : "Buat & Buka"}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
