import { useEffect, useMemo, useState } from "react";
import {
  ExternalLink,
  Plus,
  RefreshCw,
  Search,
  Trash2
} from "lucide-react";
import type { BroadcastTemplateId, Rundown, SessionSummary } from "@newscg/shared";
import { api, mutate } from "../../api";
import { buildOutputUrl } from "../routing";
import { CreateRundownModal } from "./CreateRundownModal";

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
  onSwitchClassicUi: () => void;
  onRefresh: () => Promise<void>;
  onToast: (message: string) => void;
}

export function SessionsLobby({
  rundowns,
  onOpenSession,
  onSwitchClassicUi,
  onRefresh,
  onToast
}: SessionsLobbyProps) {
  const [sessions, setSessions] = useState<SessionSummary[]>([]);
  const [loading, setLoading] = useState(false);
  const [clock, setClock] = useState(() => formatWibClock());
  const [query, setQuery] = useState("");
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [createOpen, setCreateOpen] = useState(false);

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
          firstHeadline:
            r.items[0]?.graphics[0]?.draftFields?.headline || r.items[0]?.title || "",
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
      {/* Clean Topbar matching StudioHeader */}
      <header className="sc-header">
        <div className="flex items-center gap-2.5 min-w-0">
          <span className="font-bold text-[14px] text-white tracking-tight">NewsCG</span>
          <span className="text-[#374151]">/</span>
          <span className="text-[12.5px] text-[#8b95a5] truncate">
            Daftar Sesi Rundown
          </span>
        </div>

        <div className="flex items-center gap-2.5 shrink-0">
          <span className="sc-mono text-[12px] text-[#cbd5e1] hidden sm:inline">
            {clock} WIB
          </span>
          <button
            type="button"
            onClick={onSwitchClassicUi}
            title="Beralih ke Tampilan Klasik (UI Lama)"
            className="h-8 px-3 rounded bg-[#1b202b] hover:bg-[#252c3b] border border-[#2d3544] text-[#cbd5e1] hover:text-white text-[12px] font-semibold transition-colors"
          >
            UI Klasik
          </button>
          <button
            type="button"
            onClick={() => setCreateOpen(true)}
            className="h-8 px-3.5 rounded bg-[#16a34a] hover:bg-[#15803d] text-white text-[12px] font-semibold inline-flex items-center gap-1.5 transition-colors"
          >
            <Plus size={14} />
            <span>Buat Rundown Baru</span>
          </button>
        </div>
      </header>

      {/* Main Centered List */}
      <main className="flex-1 w-full max-w-4xl mx-auto px-4 py-8 flex flex-col gap-4">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h1 className="text-[18px] font-bold text-white m-0">Sesi Siaran Aktif</h1>
            <p className="text-[12.5px] text-[#8b95a5] mt-0.5 mb-0">
              Satu sesi untuk satu rundown. Pilih sesi untuk langsung masuk ke panel kontrol.
            </p>
          </div>

          <div className="flex items-center gap-2 w-full sm:w-auto">
            <div className="relative flex-1 sm:w-64">
              <Search
                size={13}
                className="absolute left-2.5 top-1/2 -translate-y-1/2 text-[#606a7a] pointer-events-none"
              />
              <input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Cari nama rundown..."
                className="sc-input pl-8 h-8 text-[12px]"
              />
            </div>

            <button
              type="button"
              onClick={() => void fetchSessions()}
              title="Muat ulang daftar sesi"
              className="h-8 w-8 rounded bg-[#151922] hover:bg-[#1e2430] border border-[#252b37] text-[#94a3b8] hover:text-white inline-flex items-center justify-center shrink-0"
            >
              <RefreshCw size={13} className={loading ? "animate-spin" : ""} />
            </button>
          </div>
        </div>

        {/* Sessions Card List */}
        <div className="sc-panel divide-y divide-[#1e2430] overflow-hidden">
          {visibleSessions.length === 0 ? (
            <div className="p-12 text-center text-[12.5px] text-[#606a7a]">
              {sessions.length === 0
                ? 'Belum ada sesi rundown. Klik "Buat Rundown Baru" untuk memulai.'
                : "Tidak ada sesi yang cocok dengan pencarian."}
            </div>
          ) : (
            visibleSessions.map((s) => {
              const isDeleting = confirmDeleteId === s.sessionId;
              const outputUrl = buildOutputUrl(s.sessionId);

              return (
                <div
                  key={s.sessionId}
                  className="px-4 py-3.5 hover:bg-[#191f2b]/70 transition-colors flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <span
                        className={`sc-mono text-[10px] font-bold tracking-wide ${
                          s.isOnAir ? "text-[#ef4444]" : "text-[#22c55e]"
                        }`}
                      >
                        {s.isOnAir ? "ON AIR" : "SIAP"}
                      </span>
                      <span className="font-bold text-[13.5px] text-white truncate">
                        {s.programName}
                        {s.title ? ` — ${s.title}` : ""}
                      </span>
                    </div>

                    {s.firstHeadline && (
                      <div className="text-[12px] text-[#94a3b8] truncate mt-0.5">
                        {s.firstHeadline}
                      </div>
                    )}

                    <div className="text-[11px] text-[#606a7a] mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5">
                      <span>{TEMPLATE_LABEL[s.broadcastTemplate] || s.broadcastTemplate}</span>
                      <span>·</span>
                      <span>{s.storyCount} berita</span>
                      <span>·</span>
                      <span className="sc-mono">#{s.sessionId}</span>
                      <span>·</span>
                      <span>{formatRelativeTime(s.updatedAt)}</span>
                      {s.outputClientsCount > 0 && (
                        <>
                          <span>·</span>
                          <span className="text-[#22c55e] font-semibold">
                            {s.outputClientsCount} output aktif
                          </span>
                        </>
                      )}
                    </div>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    {isDeleting ? (
                      <>
                        <button
                          type="button"
                          onClick={() => void handleDelete(s.sessionId)}
                          className="h-8 px-3 rounded bg-[#dc2626] hover:bg-[#b91c1c] text-white text-[12px] font-semibold"
                        >
                          Ya, Hapus
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(null)}
                          className="h-8 px-2.5 rounded bg-[#1b202b] hover:bg-[#252c3b] border border-[#2d3544] text-[#cbd5e1] text-[12px]"
                        >
                          Batal
                        </button>
                      </>
                    ) : (
                      <>
                        <button
                          type="button"
                          onClick={() => onOpenSession(s.sessionId)}
                          className="h-8 px-3.5 rounded bg-[#2563eb] hover:bg-[#1d4ed8] text-white text-[12px] font-semibold transition-colors"
                        >
                          Buka Kontrol
                        </button>
                        <button
                          type="button"
                          onClick={() => window.open(outputUrl, "_blank")}
                          title="Buka Output transparan di tab baru"
                          className="h-8 px-3 rounded bg-[#1b202b] hover:bg-[#252c3b] border border-[#2d3544] text-[#cbd5e1] hover:text-white text-[12px] font-semibold inline-flex items-center gap-1.5 transition-colors"
                        >
                          <span>Output</span>
                          <ExternalLink size={12} />
                        </button>
                        <button
                          type="button"
                          disabled={s.isOnAir}
                          onClick={() => setConfirmDeleteId(s.sessionId)}
                          title="Hapus rundown"
                          className="h-8 w-8 rounded hover:bg-[#2c1417] text-[#606a7a] hover:text-[#f87171] inline-flex items-center justify-center transition-colors"
                        >
                          <Trash2 size={14} />
                        </button>
                      </>
                    )}
                  </div>
                </div>
              );
            })
          )}
        </div>
      </main>

      {createOpen && (
        <CreateRundownModal
          onClose={() => setCreateOpen(false)}
          onCreated={async (id) => {
            setCreateOpen(false);
            await onRefresh();
            onOpenSession(id);
          }}
        />
      )}
    </div>
  );
}
