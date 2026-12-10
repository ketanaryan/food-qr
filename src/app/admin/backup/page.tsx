"use client";
import { useState } from "react";

export default function BackupPage() {
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const download = async () => {
    setBusy(true); setMsg("");
    try {
      const r = await fetch("/api/admin/backup", { cache: "no-store" });
      if (!r.ok) throw new Error((await r.json().catch(() => ({}))).message || "Failed");
      const blob = await r.blob();
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = `white-bliss-backup-${new Date().toISOString().slice(0, 10)}.json`;
      a.click();
      URL.revokeObjectURL(a.href);
      setMsg("Backup downloaded. Keep it somewhere safe (Google Drive / pen drive).");
    } catch (e: any) { setMsg(e.message || "Failed"); }
    setBusy(false);
  };
  return (
    <div className="p-4 md:p-8 max-w-2xl mx-auto space-y-4">
      <h1 className="text-2xl font-bold">Data Backup</h1>
      <p className="text-sm text-gray-600">
        Every night at 2:00 AM the system saves a full copy (orders, menu, inventory, invoice numbers, audit log) to a private Supabase Storage bucket
        called <b>backups</b> and keeps the last 30 days. You can also download a copy yourself any time.
      </p>
      <button onClick={download} disabled={busy} className="rounded-xl bg-emerald-600 px-5 py-3 font-bold text-white disabled:opacity-50">
        {busy ? "Preparing…" : "⬇ Download full backup now"}
      </button>
      {msg && <p className="text-sm text-gray-700">{msg}</p>}
    </div>
  );
}
