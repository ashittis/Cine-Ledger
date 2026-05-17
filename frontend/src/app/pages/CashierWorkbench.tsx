import { useState } from "react";
import { useNavigate } from "react-router";
import { Bell, FileText, Check } from "lucide-react";

interface InboxItem {
  id: string;
  description: string;
  amount: number;
  ep: string;
  fieldsCompleted: number;
  totalFields: number;
}

const mockInbox: InboxItem[] = [
  {
    id: "1",
    description: "Camera equipment rental",
    amount: 45000,
    ep: "Raj Arora",
    fieldsCompleted: 4,
    totalFields: 7,
  },
  {
    id: "2",
    description: "Location permit fees",
    amount: 12500,
    ep: "Raj Arora",
    fieldsCompleted: 7,
    totalFields: 7,
  },
  {
    id: "3",
    description: "Catering for crew",
    amount: 8500,
    ep: "Priya Shah",
    fieldsCompleted: 2,
    totalFields: 7,
  },
  {
    id: "4",
    description: "Transportation",
    amount: 15000,
    ep: "Raj Arora",
    fieldsCompleted: 6,
    totalFields: 7,
  },
];

export function CashierWorkbench() {
  const navigate = useNavigate();
  const [activeTab, setActiveTab] = useState<"new" | "progress" | "ready">("new");
  const [selectedItem, setSelectedItem] = useState<string>(mockInbox[0].id);
  const [autoSaving, setAutoSaving] = useState(false);

  const selectedRequest = mockInbox.find((item) => item.id === selectedItem);
  const readyCount = mockInbox.filter((item) => item.fieldsCompleted === item.totalFields).length;

  const handleBulkSubmit = () => {
    navigate("/cashier/bulk-submit");
  };

  return (
    <div className="min-h-screen bg-white flex flex-col">
      {/* Top Strip */}
      <div className="flex items-center justify-between px-6 py-4 border-b border-border">
        <div className="flex items-center gap-6">
          <div className="flex items-center">
            <h1 className="text-[20px] font-semibold tracking-tight">ProdFlow</h1>
            <div className="w-16 h-0.5 bg-accent ml-2"></div>
          </div>

          <select className="px-4 py-2 bg-input-background border border-border rounded-lg text-[14px] font-medium focus:outline-none focus:ring-2 focus:ring-primary">
            <option>Midnight Dreams</option>
            <option>Summer Nights</option>
            <option>Urban Tales</option>
          </select>

          <div className="flex items-center gap-2 px-3 py-1.5 bg-accent/10 rounded-full">
            <div className="w-2 h-2 bg-accent rounded-full"></div>
            <span className="text-[13px] font-semibold text-accent">
              Today: ₹{(81500).toLocaleString("en-IN")}
            </span>
          </div>
        </div>

        <div className="flex items-center gap-3">
          <button className="relative w-9 h-9 flex items-center justify-center rounded-lg hover:bg-gray-100 transition-colors">
            <Bell className="w-5 h-5" />
            <div className="absolute top-1 right-1 w-2 h-2 bg-[#DC2626] rounded-full"></div>
          </button>
          <div className="w-9 h-9 bg-primary rounded-full flex items-center justify-center text-white font-medium text-[14px]">
            AN
          </div>
        </div>
      </div>

      {/* Split Pane */}
      <div className="flex-1 flex overflow-hidden">
        {/* Left Pane - 32% */}
        <div className="w-[32%] border-r border-border flex flex-col">
          {/* Tabs */}
          <div className="flex border-b border-border">
            <button
              onClick={() => setActiveTab("new")}
              className={`flex-1 py-3 text-[13px] font-medium uppercase tracking-wide transition-colors ${
                activeTab === "new"
                  ? "text-primary border-b-2 border-primary"
                  : "text-muted-foreground hover:text-foreground"
              }`}
            >
              New ({mockInbox.length})
            </button>
            <button
              onClick={() => setActiveTab("progress")}
              className={`flex-1 py-3 text-[13px] font-medium uppercase tracking-wide transition-colors ${
                activeTab === "progress"
                  ? "text-primary border-b-2 border-primary"
                  : "text-muted-foreground hover:text-foreground"
              }`}
            >
              In Progress
            </button>
            <button
              onClick={() => setActiveTab("ready")}
              className={`flex-1 py-3 text-[13px] font-medium uppercase tracking-wide transition-colors ${
                activeTab === "ready"
                  ? "text-primary border-b-2 border-primary"
                  : "text-muted-foreground hover:text-foreground"
              }`}
            >
              Ready ({readyCount})
            </button>
          </div>

          {/* Inbox List */}
          <div className="flex-1 overflow-y-auto">
            {mockInbox.map((item) => {
              const isComplete = item.fieldsCompleted === item.totalFields;
              const progressPercent = (item.fieldsCompleted / item.totalFields) * 100;

              return (
                <div
                  key={item.id}
                  onClick={() => setSelectedItem(item.id)}
                  className={`relative px-4 py-4 border-b border-border cursor-pointer hover:bg-gray-50 transition-colors ${
                    selectedItem === item.id ? "bg-blue-50" : ""
                  }`}
                >
                  {/* 4px completion stripe */}
                  <div
                    className="absolute left-0 top-0 bottom-0 w-1 bg-[#16A34A] transition-all"
                    style={{ height: `${progressPercent}%` }}
                  ></div>

                  <div className="pl-2">
                    <div className="flex items-start justify-between mb-2">
                      <h3 className="font-medium text-[14px] leading-tight">
                        {item.description}
                      </h3>
                      {isComplete && (
                        <Check className="w-4 h-4 text-[#16A34A] flex-shrink-0 ml-2" />
                      )}
                    </div>

                    <div className="text-[20px] font-semibold tabular-nums mb-2">
                      ₹{item.amount.toLocaleString("en-IN")}
                    </div>

                    <div className="flex items-center justify-between text-[12px]">
                      <span className="text-muted-foreground">{item.ep}</span>
                      <span
                        className={`font-medium ${
                          isComplete ? "text-[#16A34A]" : "text-[#F59E0B]"
                        }`}
                      >
                        {item.fieldsCompleted}/{item.totalFields} fields filled
                      </span>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>

          {/* Bulk Submit Button */}
          {readyCount > 0 && (
            <div className="p-4 border-t border-border">
              <button
                onClick={handleBulkSubmit}
                className="w-full py-3 bg-[#16A34A] text-white rounded-lg font-medium hover:opacity-90 transition-opacity"
              >
                Submit {readyCount} entries →
              </button>
            </div>
          )}
        </div>

        {/* Right Pane - 68% */}
        <div className="flex-1 flex flex-col">
          {/* Form */}
          <div className="flex-1 overflow-y-auto p-6">
            {selectedRequest && (
              <div>
                <div className="mb-6">
                  <h2 className="text-[24px] font-semibold mb-1">
                    {selectedRequest.description}
                  </h2>
                  <p className="text-[14px] text-muted-foreground">
                    Requested by {selectedRequest.ep}
                  </p>
                </div>

                {/* Spreadsheet-style form */}
                <div className="space-y-0 border border-border rounded-lg overflow-hidden">
                  <div className="grid grid-cols-2 gap-px bg-border">
                    <div className="bg-white p-4">
                      <label className="block text-[11px] font-medium uppercase tracking-wide text-muted-foreground mb-2">
                        Item Description
                      </label>
                      <input
                        type="text"
                        defaultValue={selectedRequest.description}
                        className="w-full text-[15px] focus:outline-none border-b border-transparent focus:border-primary transition-colors pb-1"
                      />
                    </div>

                    <div className="bg-white p-4">
                      <label className="block text-[11px] font-medium uppercase tracking-wide text-muted-foreground mb-2">
                        Requested Amount
                      </label>
                      <input
                        type="text"
                        defaultValue={`₹${selectedRequest.amount.toLocaleString("en-IN")}`}
                        className="w-full text-[15px] font-semibold tabular-nums focus:outline-none border-b border-transparent focus:border-primary transition-colors pb-1"
                      />
                    </div>

                    <div className="bg-white p-4">
                      <label className="block text-[11px] font-medium uppercase tracking-wide text-muted-foreground mb-2">
                        Actual Amount
                      </label>
                      <input
                        type="text"
                        placeholder="Enter actual"
                        className="w-full text-[15px] font-semibold tabular-nums focus:outline-none border-b border-transparent focus:border-primary transition-colors pb-1"
                      />
                    </div>

                    <div className="bg-white p-4">
                      <label className="block text-[11px] font-medium uppercase tracking-wide text-muted-foreground mb-2">
                        Vendor Name
                      </label>
                      <input
                        type="text"
                        placeholder="Enter vendor"
                        className="w-full text-[15px] focus:outline-none border-b border-transparent focus:border-primary transition-colors pb-1"
                      />
                    </div>

                    <div className="bg-white p-4">
                      <label className="block text-[11px] font-medium uppercase tracking-wide text-muted-foreground mb-2">
                        Invoice Number
                      </label>
                      <input
                        type="text"
                        placeholder="INV-"
                        className="w-full text-[15px] focus:outline-none border-b border-transparent focus:border-primary transition-colors pb-1"
                      />
                    </div>

                    <div className="bg-white p-4">
                      <label className="block text-[11px] font-medium uppercase tracking-wide text-muted-foreground mb-2">
                        Invoice Date
                      </label>
                      <input
                        type="date"
                        className="w-full text-[15px] focus:outline-none border-b border-transparent focus:border-primary transition-colors pb-1"
                      />
                    </div>
                  </div>
                </div>

                {/* Payment Method */}
                <div className="mt-6">
                  <label className="block text-[12px] font-medium uppercase tracking-wide text-foreground mb-3">
                    Payment Method
                  </label>
                  <div className="grid grid-cols-3 gap-3">
                    {["Cash", "Bank Transfer", "Cheque"].map((method) => (
                      <button
                        key={method}
                        className="p-4 border-2 border-border rounded-lg text-left hover:border-primary transition-colors"
                      >
                        <div className="w-4 h-4 border-2 border-border rounded-full mb-2"></div>
                        <div className="text-[14px] font-medium">{method}</div>
                      </button>
                    ))}
                  </div>
                </div>

                {/* Proof Thumbnail Strip */}
                <div className="mt-6">
                  <label className="block text-[12px] font-medium uppercase tracking-wide text-foreground mb-3">
                    Payment Proof
                  </label>
                  <div className="flex gap-3 items-center">
                    <button className="w-24 h-24 border-2 border-dashed border-border rounded-lg flex items-center justify-center hover:border-primary transition-colors">
                      <FileText className="w-8 h-8 text-muted-foreground" />
                    </button>
                    <div className="text-[13px] text-muted-foreground">
                      Upload invoice, receipt, or bill
                    </div>
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* Sticky Footer */}
          <div className="border-t border-border px-6 py-3 flex items-center justify-between bg-white">
            <div className="flex items-center gap-2 text-[13px] text-muted-foreground">
              {autoSaving ? (
                <>
                  <div className="w-2 h-2 bg-[#16A34A] rounded-full animate-pulse"></div>
                  <span>Saving...</span>
                </>
              ) : (
                <>
                  <div className="w-2 h-2 bg-[#16A34A] rounded-full"></div>
                  <span>All changes saved</span>
                </>
              )}
            </div>
            <div className="text-[13px] text-muted-foreground">
              Last updated 2 minutes ago
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
