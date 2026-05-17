import { useState } from "react";
import { useNavigate } from "react-router";
import { ChevronLeft, ChevronRight, Check, FileText } from "lucide-react";

interface ReviewItem {
  id: string;
  itemName: string;
  amount: number;
  ep: string;
  cashier: string;
  vendor: string;
  invoiceNo: string;
  invoiceDate: string;
  category: string;
  paymentMethod: string;
  status: "pending" | "approved" | "rejected";
}

const mockReviewItems: ReviewItem[] = [
  {
    id: "1",
    itemName: "Camera equipment rental",
    amount: 45000,
    ep: "Raj Arora",
    cashier: "Anita Nair",
    vendor: "Cine Rentals Inc",
    invoiceNo: "INV-2401",
    invoiceDate: "2026-05-14",
    category: "Equipment",
    paymentMethod: "Bank Transfer",
    status: "pending",
  },
  {
    id: "2",
    itemName: "Location permit fees",
    amount: 12500,
    ep: "Raj Arora",
    cashier: "Anita Nair",
    vendor: "City Municipal Corp",
    invoiceNo: "PMT-8821",
    invoiceDate: "2026-05-14",
    category: "Location",
    paymentMethod: "Cheque",
    status: "approved",
  },
  {
    id: "3",
    itemName: "Catering for crew (Day 3)",
    amount: 8500,
    ep: "Priya Shah",
    cashier: "Anita Nair",
    vendor: "Fresh Bites Catering",
    invoiceNo: "INV-1523",
    invoiceDate: "2026-05-15",
    category: "Catering",
    paymentMethod: "Cash",
    status: "pending",
  },
];

export function AccountantReviewDeck() {
  const navigate = useNavigate();
  const [currentIndex, setCurrentIndex] = useState(0);
  const [items, setItems] = useState(mockReviewItems);

  const currentItem = items[currentIndex];
  const totalItems = items.length;

  const handleAction = (action: "approve" | "reject" | "sendback") => {
    if (action === "approve") {
      const updatedItems = [...items];
      updatedItems[currentIndex] = { ...currentItem, status: "approved" };
      setItems(updatedItems);
      handleNext();
    }
  };

  const handlePrevious = () => {
    if (currentIndex > 0) {
      setCurrentIndex(currentIndex - 1);
    }
  };

  const handleNext = () => {
    if (currentIndex < totalItems - 1) {
      setCurrentIndex(currentIndex + 1);
    }
  };

  return (
    <div className="min-h-screen bg-white flex flex-col">
      {/* Top Strip with Progress */}
      <div className="border-b border-border">
        <div className="flex items-center justify-between px-6 py-4">
          <div className="flex items-center">
            <h1 className="text-[20px] font-semibold tracking-tight">ProdFlow</h1>
            <div className="w-16 h-0.5 bg-accent ml-2"></div>
          </div>

          <div className="flex items-center gap-4">
            <span className="text-[14px] font-medium">
              Reviewing {currentIndex + 1} of {totalItems}
            </span>
            <div className="w-9 h-9 bg-primary rounded-full flex items-center justify-center text-white font-medium text-[14px]">
              SK
            </div>
          </div>
        </div>

        {/* Progress Bar */}
        <div className="h-1 bg-gray-100">
          <div
            className="h-full bg-primary transition-all duration-300"
            style={{ width: `${((currentIndex + 1) / totalItems) * 100}%` }}
          ></div>
        </div>
      </div>

      {/* Center Stage - Split View */}
      <div className="flex-1 flex overflow-hidden">
        {/* Left 50% - Fact Sheet */}
        <div className="w-1/2 border-r border-border overflow-y-auto p-8">
          <div className="max-w-[500px]">
            <h2 className="text-[32px] font-semibold leading-tight mb-2">
              {currentItem.itemName}
            </h2>

            <div className="inline-block mb-8">
              <div className="text-[36px] font-semibold tabular-nums">
                ₹{currentItem.amount.toLocaleString("en-IN")}
              </div>
              <div className="h-1 bg-accent rounded-full mt-1"></div>
            </div>

            {/* Key-Value Pairs */}
            <div className="space-y-6">
              <div>
                <div className="text-[11px] font-medium uppercase tracking-wide text-muted-foreground mb-1">
                  Vendor
                </div>
                <div className="text-[16px] font-medium">{currentItem.vendor}</div>
              </div>

              <div>
                <div className="text-[11px] font-medium uppercase tracking-wide text-muted-foreground mb-1">
                  Invoice Number
                </div>
                <div className="text-[16px] font-mono">{currentItem.invoiceNo}</div>
              </div>

              <div>
                <div className="text-[11px] font-medium uppercase tracking-wide text-muted-foreground mb-1">
                  Invoice Date
                </div>
                <div className="text-[16px]">
                  {new Date(currentItem.invoiceDate).toLocaleDateString("en-IN", {
                    day: "numeric",
                    month: "long",
                    year: "numeric",
                  })}
                </div>
              </div>

              <div>
                <div className="text-[11px] font-medium uppercase tracking-wide text-muted-foreground mb-1">
                  Category
                </div>
                <div className="text-[16px]">{currentItem.category}</div>
              </div>

              <div>
                <div className="text-[11px] font-medium uppercase tracking-wide text-muted-foreground mb-1">
                  Payment Method
                </div>
                <div className="text-[16px]">{currentItem.paymentMethod}</div>
              </div>
            </div>

            {/* Vertical Workflow Timeline */}
            <div className="mt-8 pt-8 border-t border-border">
              <div className="text-[11px] font-medium uppercase tracking-wide text-muted-foreground mb-4">
                Workflow
              </div>
              <div className="space-y-4">
                <div className="flex items-center gap-3">
                  <div className="w-8 h-8 bg-[#16A34A] rounded-full flex items-center justify-center text-white text-[12px] font-medium">
                    RA
                  </div>
                  <div>
                    <div className="text-[14px] font-medium">{currentItem.ep}</div>
                    <div className="text-[12px] text-muted-foreground">
                      Executive Producer
                    </div>
                  </div>
                </div>

                <div className="ml-4 w-0.5 h-4 bg-[#16A34A]"></div>

                <div className="flex items-center gap-3">
                  <div className="w-8 h-8 bg-[#16A34A] rounded-full flex items-center justify-center text-white text-[12px] font-medium">
                    AN
                  </div>
                  <div>
                    <div className="text-[14px] font-medium">{currentItem.cashier}</div>
                    <div className="text-[12px] text-muted-foreground">Cashier</div>
                  </div>
                </div>

                <div className="ml-4 w-0.5 h-4 bg-primary"></div>

                <div className="flex items-center gap-3">
                  <div className="w-8 h-8 bg-primary rounded-full flex items-center justify-center text-white text-[12px] font-medium">
                    SK
                  </div>
                  <div>
                    <div className="text-[14px] font-medium">Sangeeta Kumar</div>
                    <div className="text-[12px] text-muted-foreground">
                      Accountant · Reviewing
                    </div>
                  </div>
                </div>

                <div className="ml-4 w-0.5 h-4 bg-gray-300"></div>

                <div className="flex items-center gap-3 opacity-50">
                  <div className="w-8 h-8 bg-gray-300 rounded-full flex items-center justify-center text-white text-[12px] font-medium">
                    VM
                  </div>
                  <div>
                    <div className="text-[14px] font-medium">Vikram Malhotra</div>
                    <div className="text-[12px] text-muted-foreground">Owner</div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* Right 50% - PDF Viewer */}
        <div className="w-1/2 bg-gray-50 flex items-center justify-center p-8">
          <div className="w-full max-w-[600px] bg-white border border-border rounded-lg shadow-sm p-8">
            <div className="flex items-center justify-center h-[600px]">
              <div className="text-center">
                <FileText className="w-16 h-16 mx-auto mb-4 text-muted-foreground" />
                <p className="text-[14px] text-muted-foreground">Invoice PDF Preview</p>
                <p className="text-[13px] text-muted-foreground mt-1">
                  {currentItem.invoiceNo}
                </p>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Action Bar */}
      <div className="border-t border-border px-6 py-4 flex items-center justify-between bg-white">
        <button
          onClick={handlePrevious}
          disabled={currentIndex === 0}
          className="flex items-center gap-2 px-4 py-2 text-[14px] font-medium hover:bg-gray-100 rounded-lg transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
        >
          <ChevronLeft className="w-5 h-5" />
          Previous
        </button>

        <div className="flex items-center gap-3">
          <button className="px-5 py-2.5 text-[14px] font-medium text-[#DC2626] border border-[#DC2626] rounded-lg hover:bg-[#DC2626] hover:text-white transition-colors">
            Reject
          </button>
          <button className="px-5 py-2.5 text-[14px] font-medium text-[#F59E0B] border border-[#F59E0B] rounded-lg hover:bg-[#F59E0B] hover:text-white transition-colors">
            Send Back
          </button>
          <button
            onClick={() => handleAction("approve")}
            className="px-6 py-2.5 text-[14px] font-semibold bg-[#16A34A] text-white rounded-lg hover:opacity-90 transition-opacity"
          >
            Approve & forward to Owner
          </button>
        </div>

        <button
          onClick={handleNext}
          disabled={currentIndex === totalItems - 1}
          className="flex items-center gap-2 px-4 py-2 text-[14px] font-medium hover:bg-gray-100 rounded-lg transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
        >
          Skip
          <ChevronRight className="w-5 h-5" />
        </button>
      </div>

      {/* Bottom Filmstrip */}
      <div className="border-t border-border bg-gray-50 px-6 py-4 overflow-x-auto">
        <div className="flex gap-4">
          {items.map((item, index) => (
            <button
              key={item.id}
              onClick={() => setCurrentIndex(index)}
              className={`relative flex-shrink-0 w-[200px] bg-white border-2 rounded-lg p-4 text-left transition-all ${
                index === currentIndex
                  ? "border-primary shadow-md"
                  : "border-transparent hover:border-gray-300"
              } ${item.status === "approved" ? "opacity-60" : ""}`}
            >
              {item.status === "approved" && (
                <div className="absolute top-2 right-2 w-6 h-6 bg-[#16A34A] rounded-full flex items-center justify-center">
                  <Check className="w-4 h-4 text-white" />
                </div>
              )}

              <div className="text-[13px] font-medium leading-tight mb-2 pr-6">
                {item.itemName}
              </div>
              <div className="text-[18px] font-semibold tabular-nums">
                ₹{item.amount.toLocaleString("en-IN")}
              </div>
              <div className="text-[11px] text-muted-foreground mt-1">
                {item.vendor}
              </div>
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
