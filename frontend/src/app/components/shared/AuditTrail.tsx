import { formatDateTime } from "@/app/lib/formatters";

interface AuditLog {
  id: string;
  action: string;
  user_name: string;
  created_at: string;
}

export function AuditTrail({ logs }: { logs: AuditLog[] }) {
  if (!logs.length) {
    return (
      <p className="text-[12px] text-muted-foreground py-4 text-center">No activity yet</p>
    );
  }

  return (
    <div className="space-y-0">
      {logs.map((log, i) => (
        <div key={log.id} className="flex gap-3">
          <div className="flex flex-col items-center">
            <div className="w-6 h-6 rounded-md bg-foreground text-background text-[10px] font-semibold flex items-center justify-center flex-shrink-0">
              {log.user_name ? log.user_name[0].toUpperCase() : "?"}
            </div>
            {i < logs.length - 1 && <div className="w-px flex-1 bg-border my-1" />}
          </div>
          <div className="pb-4 min-w-0">
            <p className="text-[13px] text-foreground leading-tight">{log.action}</p>
            <p className="text-[11px] text-muted-foreground mt-1 font-mono tabular-nums">
              {log.user_name && <span className="font-medium">{log.user_name}</span>}
              {log.user_name && " · "}
              {formatDateTime(log.created_at)}
            </p>
          </div>
        </div>
      ))}
    </div>
  );
}
