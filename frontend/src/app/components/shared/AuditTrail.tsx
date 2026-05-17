import { formatDateTime } from "@/app/lib/formatters";

interface AuditLog {
  id: string;
  action: string;
  user_name: string;
  created_at: string;
}

export function AuditTrail({ logs }: { logs: AuditLog[] }) {
  if (!logs.length) {
    return <p className="text-sm text-gray-400 py-4 text-center">No activity yet</p>;
  }

  return (
    <div className="space-y-0">
      {logs.map((log, i) => (
        <div key={log.id} className="flex gap-3">
          <div className="flex flex-col items-center">
            <div className="w-7 h-7 rounded-full bg-[#1A2B4A] flex items-center justify-center text-white text-xs font-medium flex-shrink-0">
              {log.user_name ? log.user_name[0].toUpperCase() : "?"}
            </div>
            {i < logs.length - 1 && <div className="w-px flex-1 bg-gray-200 my-1" />}
          </div>
          <div className="pb-4 min-w-0">
            <p className="text-sm text-[#1A2B4A] font-medium leading-tight">{log.action}</p>
            <p className="text-xs text-gray-400 mt-0.5">
              {log.user_name && <span className="font-medium">{log.user_name} · </span>}
              {formatDateTime(log.created_at)}
            </p>
          </div>
        </div>
      ))}
    </div>
  );
}
