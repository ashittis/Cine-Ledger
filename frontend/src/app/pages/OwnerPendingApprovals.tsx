import { useNavigate } from "react-router";
import { ArrowLeft, FileText, CheckCircle } from "lucide-react";

interface PendingItem {
  id: string;
  itemName: string;
  amount: number;
  project: string;
  accountant: string;
  vendor: string;
  invoiceNo: string;
  category: string;
  paymentMethod: string;
}

const mockPendingItems: PendingItem[] = [
  {
    id: "1",
    itemName: "Camera equipment rental",
    amount: 45000,
    project: "Midnight Dreams",
    accountant: "Sangeeta Kumar",
    vendor: "Cine Rentals Inc",
    invoiceNo: "INV-2401",
    category: "Equipment",
    paymentMethod: "Bank Transfer",
  },
  {
    id: "2",
    itemName: "Location permit fees",
    amount: 12500,
    project: "Midnight Dreams",
    accountant: "Sangeeta Kumar",
    vendor: "City Municipal Corp",
    invoiceNo: "PMT-8821",
    category: "Location",
    paymentMethod: "Cheque",
  },
  {
    id: "3",
    itemName: "Catering for crew (Day 3)",
    amount: 8500,
    project: "Summer Nights",
    accountant: "Rajesh Iyer",
    vendor: "Fresh Bites Catering",
    invoiceNo: "INV-1523",
    category: "Catering",
    paymentMethod: "Cash",
  },
  {
    id: "4",
    itemName: "Transportation - Van hire",
    amount: 15000,
    project: "Midnight Dreams",
    accountant: "Sangeeta Kumar",
    vendor: "Metro Van Hire",
    invoiceNo: "INV-9442",
    category: "Transport",
    paymentMethod: "Bank Transfer",
  },
];

export function OwnerPendingApprovals() {
  const navigate = useNavigate();

  return (
    <div className="min-h-screen bg-white">
      {/* Slim Top Bar */}
      <div className="border-b border-border px-6 py-4">
        <div className="flex items-center gap-4">
          <button
            onClick={() => navigate("/owner")}
            className="w-9 h-9 flex items-center justify-center rounded-lg hover:bg-gray-100 transition-colors"
          >
            <ArrowLeft className="w-5 h-5" />
          </button>
          <div>
            <h1 className="text-[20px] font-semibold">Pending Approvals</h1>
            <p className="text-[13px] text-muted-foreground">
              {mockPendingItems.length} items awaiting final approval
            </p>
          </div>
        </div>
      </div>

      {/* Vertical Scroll of Cards */}
      <div className="px-8 py-6 max-w-[1200px] mx-auto space-y-6">
        {mockPendingItems.map((item) => (
          <div
            key={item.id}
            className="bg-white border border-border rounded-lg overflow-hidden hover:shadow-lg transition-shadow"
          >
            {/* Top Section */}
            <div className="bg-gray-50 px-6 py-5 border-b border-border">
              <div className="flex items-start justify-between">
                <div className="flex-1">
                  <h3 className="text-[24px] font-semibold mb-1">{item.itemName}</h3>
                  <div className="flex items-center gap-3 text-[14px] text-muted-foreground">
                    <span>{item.project}</span>
                    <span>·</span>
                    <div className="flex items-center gap-1.5">
                      <CheckCircle className="w-4 h-4 text-[#16A34A]" />
                      <span>Approved by {item.accountant}</span>
                    </div>
                  </div>
                </div>
                <div>
                  <div className="inline-block">
                    <div className="text-[32px] font-semibold tabular-nums text-right">
                      ₹{item.amount.toLocaleString("en-IN")}
                    </div>
                    <div className="h-1 bg-accent rounded-full mt-1"></div>
                  </div>
                </div>
              </div>
            </div>

            {/* Body - Two Column */}
            <div className="grid grid-cols-2 gap-6 p-6">
              {/* Left - Fact Sheet */}
              <div className="space-y-4">
                <div>
                  <div className="text-[11px] font-medium uppercase tracking-wide text-muted-foreground mb-1">
                    Vendor
                  </div>
                  <div className="text-[15px] font-medium">{item.vendor}</div>
                </div>

                <div>
                  <div className="text-[11px] font-medium uppercase tracking-wide text-muted-foreground mb-1">
                    Invoice Number
                  </div>
                  <div className="text-[15px] font-mono">{item.invoiceNo}</div>
                </div>

                <div>
                  <div className="text-[11px] font-medium uppercase tracking-wide text-muted-foreground mb-1">
                    Category
                  </div>
                  <div className="text-[15px]">{item.category}</div>
                </div>

                <div>
                  <div className="text-[11px] font-medium uppercase tracking-wide text-muted-foreground mb-1">
                    Payment Method
                  </div>
                  <div className="text-[15px]">{item.paymentMethod}</div>
                </div>
              </div>

              {/* Right - Inline PDF */}
              <div className="bg-gray-50 rounded-lg border border-border flex items-center justify-center p-8">
                <div className="text-center">
                  <FileText className="w-12 h-12 mx-auto mb-3 text-muted-foreground" />
                  <p className="text-[13px] text-muted-foreground">Invoice Preview</p>
                  <p className="text-[12px] text-muted-foreground mt-1 font-mono">
                    {item.invoiceNo}
                  </p>
                </div>
              </div>
            </div>

            {/* Footer - Actions */}
            <div className="bg-gray-50 border-t border-border px-6 py-4">
              <div className="flex gap-3">
                <button className="flex-1 py-2.5 text-[14px] font-medium text-muted-foreground border border-border rounded-lg hover:bg-white transition-colors">
                  Skip
                </button>
                <button className="flex-1 py-2.5 text-[14px] font-medium text-[#DC2626] border border-[#DC2626] rounded-lg hover:bg-[#DC2626] hover:text-white transition-colors">
                  Reject
                </button>
                <button className="flex-[2] py-2.5 text-[14px] font-semibold bg-[#16A34A] text-white rounded-lg hover:opacity-90 transition-opacity">
                  Approve & Process Payment
                </button>
              </div>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
