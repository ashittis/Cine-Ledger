import { useEffect, useState } from "react";
import { useParams, useNavigate } from "react-router";
import { api } from "@/app/lib/api";
import { AmountDisplay } from "@/app/components/shared/AmountDisplay";
import { formatEntryNumber } from "@/app/lib/formatters";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/app/components/ui/tabs";
import { Package } from "lucide-react";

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
  const { projectId } = useParams<{ projectId: string }>();
  const navigate = useNavigate();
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
          <Package size={18} className="text-[#1A2B4A]" />
          <div>
            <h1 className="text-base font-semibold text-[#1A2B4A]">Inventory</h1>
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
                <div className="bg-white rounded-xl border border-gray-200 overflow-hidden">
                  <table className="w-full text-sm">
                    <thead>
                      <tr className="border-b bg-gray-50">
                        <th className="text-left px-4 py-3 text-gray-400 font-medium text-xs">#</th>
                        <th className="text-left px-4 py-3 text-gray-400 font-medium text-xs">DESCRIPTION</th>
                        <th className="text-left px-4 py-3 text-gray-400 font-medium text-xs">VENDOR</th>
                        <th className="text-left px-4 py-3 text-gray-400 font-medium text-xs">CATEGORY</th>
                        <th className="text-right px-4 py-3 text-gray-400 font-medium text-xs">AMOUNT</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-gray-100">
                      {dept.items.map((item) => (
                        <tr
                          key={item.id}
                          className="hover:bg-gray-50/50 cursor-pointer"
                          onClick={() => navigate(`/entries/${item.id}`)}
                        >
                          <td className="px-4 py-3 font-mono text-gray-400 text-xs">
                            {formatEntryNumber(item.entry_number)}
                          </td>
                          <td className="px-4 py-3 max-w-[240px]">
                            <p className="truncate font-medium text-[#1A2B4A]">{item.description}</p>
                          </td>
                          <td className="px-4 py-3 text-gray-600 truncate max-w-[140px]">
                            {item.vendor_name}
                          </td>
                          <td className="px-4 py-3 text-gray-500 text-xs">{item.category}</td>
                          <td className="px-4 py-3 text-right">
                            <AmountDisplay amount={item.net_payable} className="text-sm font-semibold" />
                          </td>
                        </tr>
                      ))}
                    </tbody>
                    <tfoot>
                      <tr className="bg-gray-50 border-t">
                        <td colSpan={4} className="px-4 py-3 text-xs font-medium text-gray-500">
                          Department Total
                        </td>
                        <td className="px-4 py-3 text-right">
                          <AmountDisplay amount={dept.total} className="text-sm font-semibold text-[#1A2B4A]" />
                        </td>
                      </tr>
                    </tfoot>
                  </table>
                </div>
              </TabsContent>
            ))}
          </Tabs>
        )}
      </div>
    </div>
  );
}
