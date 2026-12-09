"use client";
import { useEffect, useState } from "react";

type Entry = { at: string; actor: string; action: string; details: Record<string, unknown> };

export default function AuditPage() {
  const [entries, setEntries] = useState<Entry[]>([]);
  const [err, setErr] = useState("");
  useEffect(() => {
    fetch("/api/admin/audit", { cache: "no-store" })
      .then(r => r.json())
      .then(j => (j.success ? setEntries(j.entries) : setErr(j.message || "Failed")))
      .catch(() => setErr("Network error"));
  }, []);
  return (
    <div className="p-4 md:p-8 max-w-5xl mx-auto">
      <h1 className="text-2xl font-bold mb-1">Audit Log</h1>
      <p className="text-sm text-gray-500 mb-4">Discounts, voids/rejections, settlements and table moves (latest 500).</p>
      {err && <p className="text-red-600">{err}</p>}
      <div className="overflow-x-auto border rounded-lg">
        <table className="w-full text-sm">
          <thead className="bg-gray-100 text-left"><tr><th className="p-2">Time</th><th className="p-2">By</th><th className="p-2">Action</th><th className="p-2">Details</th></tr></thead>
          <tbody>
            {entries.map((e, i) => (
              <tr key={i} className="border-t align-top">
                <td className="p-2 whitespace-nowrap">{new Date(e.at).toLocaleString("en-IN")}</td>
                <td className="p-2">{e.actor}</td>
                <td className="p-2 font-medium">{e.action}</td>
                <td className="p-2 text-gray-600 break-all">{JSON.stringify(e.details)}</td>
              </tr>
            ))}
            {entries.length === 0 && !err && <tr><td className="p-4 text-gray-400" colSpan={4}>No entries yet.</td></tr>}
          </tbody>
        </table>
      </div>
    </div>
  );
}
