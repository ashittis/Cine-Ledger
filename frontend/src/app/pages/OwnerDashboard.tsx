import { useState } from "react";
import { useNavigate } from "react-router";
import { TrendingUp, Bell } from "lucide-react";
import { AreaChart, Area, XAxis, YAxis, ResponsiveContainer, Tooltip } from "recharts";

const chartData = [
  { date: "Mon", amount: 45000 },
  { date: "Tue", amount: 52000 },
  { date: "Wed", amount: 48000 },
  { date: "Thu", amount: 68000 },
  { date: "Fri", amount: 81500 },
  { date: "Sat", amount: 62000 },
  { date: "Today", amount: 184500 },
];

const projectBreakdown = [
  { name: "Midnight Dreams", amount: 284500, color: "#0F62FE", share: 45 },
  { name: "Summer Nights", amount: 189000, color: "#16A34A", share: 30 },
  { name: "Urban Tales", amount: 158000, color: "#F59E0B", share: 25 },
];

const categoryBreakdown = [
  { name: "Equipment", amount: 245000, share: 39 },
  { name: "Location", amount: 156000, share: 25 },
  { name: "Catering", amount: 98000, share: 16 },
  { name: "Transport", amount: 78000, share: 12 },
  { name: "Other", amount: 54500, share: 8 },
];

interface PendingApproval {
  id: string;
  itemName: string;
  amount: number;
  project: string;
  accountant: string;
}

const pendingApprovals: PendingApproval[] = [
  {
    id: "1",
    itemName: "Camera equipment rental",
    amount: 45000,
    project: "Midnight Dreams",
    accountant: "Sangeeta Kumar",
  },
  {
    id: "2",
    itemName: "Location permit fees",
    amount: 12500,
    project: "Midnight Dreams",
    accountant: "Sangeeta Kumar",
  },
  {
    id: "3",
    itemName: "Catering for crew",
    amount: 8500,
    project: "Summer Nights",
    accountant: "Rajesh Iyer",
  },
];

export function OwnerDashboard() {
  const navigate = useNavigate();
  const [dateRange, setDateRange] = useState<"today" | "week" | "month" | "custom">("today");

  return (
    <div className="min-h-screen bg-white">
      {/* Slim Top Bar */}
      <div className="border-b border-border px-6 py-4">
        <div className="flex items-center justify-between">
          <div className="flex items-center">
            <h1 className="text-[20px] font-semibold tracking-tight">ProdFlow</h1>
            <div className="w-16 h-0.5 bg-accent ml-2"></div>
          </div>

          {/* Date Range Segmented Control */}
          <div className="flex items-center gap-1 bg-gray-100 rounded-lg p-1">
            {(["today", "week", "month", "custom"] as const).map((range) => (
              <button
                key={range}
                onClick={() => setDateRange(range)}
                className={`px-4 py-1.5 text-[13px] font-medium rounded-md transition-all capitalize ${
                  dateRange === range
                    ? "bg-white text-foreground shadow-sm"
                    : "text-muted-foreground hover:text-foreground"
                }`}
              >
                {range}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-3">
            <button className="relative w-9 h-9 flex items-center justify-center rounded-lg hover:bg-gray-100 transition-colors">
              <Bell className="w-5 h-5" />
              <div className="absolute top-1 right-1 w-2 h-2 bg-[#DC2626] rounded-full"></div>
            </button>
            <div className="w-9 h-9 bg-primary rounded-full flex items-center justify-center text-white font-medium text-[14px]">
              VM
            </div>
          </div>
        </div>
      </div>

      {/* Main Content */}
      <div className="px-8 py-8 max-w-[1400px] mx-auto">
        {/* Hero Band */}
        <div className="mb-8">
          <div className="flex items-baseline gap-4">
            <div className="inline-block">
              <div className="flex items-baseline gap-3">
                <span className="text-[72px] font-semibold tabular-nums leading-none">
                  ₹{(184500).toLocaleString("en-IN")}
                </span>
                <div className="flex items-center gap-1 text-[#16A34A] mb-2">
                  <TrendingUp className="w-6 h-6" />
                  <span className="text-[20px] font-semibold">12%</span>
                </div>
              </div>
              <div className="h-1 bg-accent rounded-full mt-2"></div>
            </div>
          </div>
          <p className="text-[15px] text-muted-foreground mt-3">
            Total spend today across all projects
          </p>
        </div>

        {/* 2x2 Mini-Stat Grid */}
        <div className="grid grid-cols-4 gap-4 mb-8">
          <div className="bg-white border border-border rounded-lg p-5">
            <div className="text-[28px] font-semibold tabular-nums text-[#F59E0B]">
              {pendingApprovals.length}
            </div>
            <div className="text-[13px] text-muted-foreground uppercase tracking-wide mt-1">
              Pending Approvals
            </div>
          </div>

          <div className="bg-white border border-border rounded-lg p-5">
            <div className="text-[28px] font-semibold tabular-nums text-[#16A34A]">
              18
            </div>
            <div className="text-[13px] text-muted-foreground uppercase tracking-wide mt-1">
              Approved Today
            </div>
          </div>

          <div className="bg-white border border-border rounded-lg p-5">
            <div className="text-[28px] font-semibold tabular-nums text-primary">3</div>
            <div className="text-[13px] text-muted-foreground uppercase tracking-wide mt-1">
              Active Projects
            </div>
          </div>

          <div className="bg-white border border-border rounded-lg p-5">
            <div className="text-[28px] font-semibold tabular-nums">
              ₹{(61500).toLocaleString("en-IN")}
            </div>
            <div className="text-[13px] text-muted-foreground uppercase tracking-wide mt-1">
              Avg per Project
            </div>
          </div>
        </div>

        {/* Trend Chart */}
        <div className="bg-white border border-border rounded-lg p-6 mb-8">
          <h3 className="text-[16px] font-semibold mb-4">7-Day Trend</h3>
          <ResponsiveContainer width="100%" height={280}>
            <AreaChart data={chartData}>
              <defs>
                <linearGradient id="colorAmount" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="5%" stopColor="#0F62FE" stopOpacity={0.08} />
                  <stop offset="95%" stopColor="#0F62FE" stopOpacity={0} />
                </linearGradient>
              </defs>
              <XAxis
                dataKey="date"
                axisLine={false}
                tickLine={false}
                tick={{ fill: "#6b7280", fontSize: 12 }}
              />
              <YAxis hide />
              <Tooltip
                contentStyle={{
                  backgroundColor: "white",
                  border: "1px solid #e5e7eb",
                  borderRadius: "8px",
                  fontSize: "14px",
                }}
                formatter={(value: number) => [`₹${value.toLocaleString("en-IN")}`, "Amount"]}
              />
              <Area
                type="monotone"
                dataKey="amount"
                stroke="#0F62FE"
                strokeWidth={2}
                fill="url(#colorAmount)"
              />
            </AreaChart>
          </ResponsiveContainer>
        </div>

        {/* Breakdown Grid */}
        <div className="grid grid-cols-2 gap-6 mb-8">
          {/* By Project */}
          <div className="bg-white border border-border rounded-lg p-6">
            <h3 className="text-[16px] font-semibold mb-4">By Project</h3>
            <div className="space-y-4">
              {projectBreakdown.map((project) => (
                <div key={project.name}>
                  <div className="flex items-center justify-between mb-2">
                    <div className="flex items-center gap-2">
                      <div
                        className="w-3 h-3 rounded-full"
                        style={{ backgroundColor: project.color }}
                      ></div>
                      <span className="text-[14px] font-medium">{project.name}</span>
                    </div>
                    <div className="flex items-center gap-3">
                      <span className="text-[14px] text-muted-foreground">
                        {project.share}%
                      </span>
                      <span className="text-[16px] font-semibold tabular-nums">
                        ₹{project.amount.toLocaleString("en-IN")}
                      </span>
                    </div>
                  </div>
                  <div className="w-full h-2 bg-gray-100 rounded-full overflow-hidden">
                    <div
                      className="h-full rounded-full transition-all"
                      style={{
                        width: `${project.share}%`,
                        backgroundColor: project.color,
                      }}
                    ></div>
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* By Category */}
          <div className="bg-white border border-border rounded-lg p-6">
            <h3 className="text-[16px] font-semibold mb-4">By Category</h3>
            <div className="space-y-3">
              {categoryBreakdown.map((category) => (
                <div key={category.name} className="flex items-center justify-between py-2">
                  <span className="text-[14px]">{category.name}</span>
                  <div className="flex items-center gap-3">
                    <span className="text-[13px] text-muted-foreground">
                      {category.share}%
                    </span>
                    <span className="text-[15px] font-semibold tabular-nums">
                      ₹{category.amount.toLocaleString("en-IN")}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>

        {/* Pending Queue */}
        <div>
          <div className="flex items-center justify-between mb-4">
            <h3 className="text-[18px] font-semibold">Pending Approvals</h3>
            <button
              onClick={() => navigate("/owner/pending")}
              className="text-[14px] text-primary font-medium hover:underline"
            >
              View all →
            </button>
          </div>

          <div className="space-y-3">
            {pendingApprovals.map((item) => (
              <div
                key={item.id}
                className="bg-white border border-border rounded-lg p-5 hover:shadow-md transition-shadow"
              >
                <div className="flex items-start justify-between mb-3">
                  <div className="flex-1">
                    <h4 className="text-[16px] font-medium mb-1">{item.itemName}</h4>
                    <div className="flex items-center gap-3 text-[13px] text-muted-foreground">
                      <span>{item.project}</span>
                      <span>·</span>
                      <span>Approved by {item.accountant}</span>
                    </div>
                  </div>
                  <div className="text-[24px] font-semibold tabular-nums">
                    ₹{item.amount.toLocaleString("en-IN")}
                  </div>
                </div>

                <div className="flex gap-2">
                  <button className="flex-1 py-2 text-[14px] font-medium text-[#DC2626] border border-[#DC2626] rounded-lg hover:bg-[#DC2626] hover:text-white transition-colors">
                    Reject
                  </button>
                  <button className="flex-[2] py-2 text-[14px] font-semibold bg-[#16A34A] text-white rounded-lg hover:opacity-90 transition-opacity">
                    Approve
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
