"use client";

import { useEffect, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import { api } from "@/app/lib/api";
import { AmountDisplay } from "@/app/components/shared/AmountDisplay";
import { formatEntryNumber } from "@/app/lib/formatters";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/app/components/ui/tabs";
import { Package } from "lucide-react";
import { SheetViewport } from "@/app/components/shared/sheet/SheetViewport";
import { useResizableColumns } from "@/app/components/shared/sheet/useResizableColumns";
import { useResizableRows } from "@/app/components/shared/sheet/useResizableRows";

const INV_COL_IDS = ["entry_number", "description", "vendor", "category", "amount"];
const INV_COL_DEFAULTS: Record<string, number> = {
  entry_number: 80, description: 280, vendor: 180, category: 140, amount: 130,
};

interface InventoryItem {
  id: string;
  entry_number: number;
  description: string;
  vendor_name: string;
  category: string;
  department: string;
  net_payable: number;
  status: string;
}

interface InventoryResponse {
  departments: {
    name: string;
    items: InventoryItem[];
    total: number;
  }[];
  grand_total: number;
}

interface Project {
  id: string;
  name: string;
  code: string;
}

export function InventoryView() {
  const { projectId } = useParams() as { projectId: string };
  const router = useRouter();
  const [data, setData] = useState<InventoryResponse | null>(null);
  const [project, setProject] = useState<Project | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!projectId) return;
    api.get<Project>(`/projects/${projectId}`).then(setProject).catch(() => {});
    api.get<InventoryResponse>(`/projects/${projectId}/inventory`)
      .then(setData)
      .catch(() => {})
      .finally(() => setLoading(false));
  }, [projectId]);

  if (loading) {
    return (
      <div className="flex items-center justify-center h-64 text-gray-400 text-sm">
        Loading inventory…
      </div>
    );
  }

  const departments = data?.departments ?? [];

  return (
    <div className="flex flex-col h-full">
      {/* Header */}
      <div className="px-5 py-4 border-b bg-white flex items-center justify-between">
        <div className="flex items-center gap-3">
          <Package size={18} className="text-foreground" />
          <div>
            <h1 className="text-base font-semibold text-foreground">Inventory</h1>
            {project && (
              <p className="text-xs text-gray-400 mt-0.5">{project.code} — {project.name}</p>
            )}
          </div>
        </div>
        {data && (
          <div className="text-right">
            <p className="text-xs text-gray-400">Grand Total (Released)</p>
            <AmountDisplay amount={data.grand_total} className="text-sm font-semibold" />
          </div>
        )}
      </div>

      {/* Content */}
      <div className="flex-1 overflow-y-auto p-5">
        {departments.length === 0 ? (
          <div className="flex flex-col items-center justify-center h-48">
            <Package size={36} className="text-gray-200 mb-3" />
            <p className="text-sm text-gray-400">No approved inventory entries yet.</p>
            <p className="text-xs text-gray-300 mt-1">
              Entries appear here once approved or payment is released.
            </p>
          </div>
        ) : (
          <Tabs defaultValue={departments[0]?.name}>
            <TabsList className="mb-4 flex-wrap h-auto gap-1">
              {departments.map((dept) => (
                <TabsTrigger key={dept.name} value={dept.name} className="text-xs">
                  {dept.name || "General"}
                  <span className="ml-1.5 text-gray-400">({dept.items.length})</span>
                </TabsTrigger>
              ))}
            </TabsList>

            {departments.map((dept) => (
              <TabsContent key={dept.name} value={dept.name}>
                <DepartmentTable dept={dept} onItemClick={(id) => router.push(`/entries/${id}`)} />
              </TabsContent>
            ))}
          </Tabs>
        )}
      </div>
    </div>
  );
}

function DepartmentTable({
  dept,
  onItemClick,
}: {
  dept: InventoryResponse["departments"][number];
  onItemClick: (id: string) => void;
}) {
  const colResize = useResizableColumns({
    storageKey: "inventory-view",
    columnIds: INV_COL_IDS,
    defaultWidths: INV_COL_DEFAULTS,
  });
  const rowResize = useResizableRows({
    storageKey: "inventory-view",
    defaultHeight: 40,
  });

  return (
    <SheetViewport storageKey="inventory-view">
      <div className="bg-white rounded-xl border border-gray-200 overflow-x-auto">
        <table className="w-full text-sm min-w-[500px]">
          <colgroup>{colResize.Colgroup}</colgroup>
          <thead className="sticky top-0 z-10">
            <tr className="border-b">
              {[
                { id: "entry_number", label: "#", align: "text-left" },
                { id: "description", label: "DESCRIPTION", align: "text-left" },
                { id: "vendor", label: "VENDOR", align: "text-left" },
                { id: "category", label: "CATEGORY", align: "text-left" },
                { id: "amount", label: "AMOUNT", align: "text-right" },
              ].map((h) => (
                <th key={h.id} className={`relative ${h.align} px-4 py-3 text-gray-400 font-medium text-xs bg-gray-50`}>
                  {h.label}
                  <span
                    {...colResize.getHandleProps(h.id)}
                    className="absolute right-0 top-0 bottom-0 w-1 cursor-col-resize hover:bg-emerald-600/40"
                    title="Drag to resize column"
                  />
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-gray-100">
            {dept.items.map((item) => {
              const rProps = rowResize.getRowProps(item.id);
              return (
                <tr
                  key={item.id}
                  className="hover:bg-gray-50/50 cursor-pointer"
                  onClick={() => onItemClick(item.id)}
                  style={rProps.style}
                >
                  <td className="relative px-4 py-3 font-mono text-gray-400 text-xs">
                    {formatEntryNumber(item.entry_number)}
                    <span
                      {...rowResize.getHandleProps(item.id)}
                      className="absolute left-0 right-0 bottom-0 h-1 cursor-row-resize hover:bg-emerald-600/40 z-10"
                      title="Drag to resize row height"
                      onClick={(e) => e.stopPropagation()}
                    />
                  </td>
                  <td className="px-4 py-3 max-w-[30vw]">
                    <p className="truncate font-medium text-foreground">{item.description}</p>
                  </td>
                  <td className="px-4 py-3 text-gray-600 truncate max-w-[20vw]">
                    {item.vendor_name}
                  </td>
                  <td className="px-4 py-3 text-gray-500 text-xs">{item.category}</td>
                  <td className="px-4 py-3 text-right">
                    <AmountDisplay amount={item.net_payable} className="text-sm font-semibold" />
                  </td>
                </tr>
              );
            })}
          </tbody>
          <tfoot>
            <tr className="bg-gray-50 border-t">
              <td colSpan={4} className="px-4 py-3 text-xs font-medium text-gray-500">
                Department Total
              </td>
              <td className="px-4 py-3 text-right">
                <AmountDisplay amount={dept.total} className="text-sm font-semibold text-foreground" />
              </td>
            </tr>
          </tfoot>
        </table>
      </div>
    </SheetViewport>
  );
}
