import { useState } from "react";
import { useNavigate } from "react-router";
import { ArrowLeft, Check } from "lucide-react";

interface Entry {
  id: string;
  description: string;
  amount: number;
  vendor: string;
  invoiceNo: string;
  checked: boolean;
}

const mockEntries: Entry[] = [
  {
    id: "1",
    description: "Camera equipment rental",
    amount: 45000,
    vendor: "Cine Rentals Inc",
    invoiceNo: "INV-2401",
    checked: true,
  },
  {
    id: "2",
    description: "Location permit fees",
    amount: 12500,
    vendor: "City Municipal Corp",
    invoiceNo: "PMT-8821",
    checked: true,
  },
  {
    id: "3",
    description: "Catering for crew",
    amount: 8500,
    vendor: "Fresh Bites Catering",
    invoiceNo: "INV-1523",
    checked: true,
  },
  {
    id: "4",
    description: "Transportation",
    amount: 15000,
    vendor: "Metro Van Hire",
    invoiceNo: "INV-9442",
    checked: true,
  },
  {
    id: "5",
    description: "Props purchase",
    amount: 22500,
    vendor: "Stage Props Co",
    invoiceNo: "INV-7736",
    checked: true,
  },
  {
    id: "6",
    description: "Lighting equipment",
    amount: 81000,
    vendor: "Light Masters",
    invoiceNo: "INV-5512",
    checked: true,
  },
];

export function CashierBulkSubmit() {
  const navigate = useNavigate();
  const [entries, setEntries] = useState(mockEntries);
  const [note, setNote] = useState("");

  const toggleEntry = (id: string) => {
    setEntries(entries.map((e) => (e.id === id ? { ...e, checked: !e.checked } : e)));
  };

  const checkedEntries = entries.filter((e) => e.checked);
  const totalAmount = checkedEntries.reduce((sum, e) => sum + e.amount, 0);

  const handleSubmit = () => {
    navigate("/cashier");
  };

  return (
    <div className="min-h-screen bg-white">
      {/* Top Strip */}
      <div className="flex items-center gap-4 px-6 py-4 border-b border-border">
        <button
          onClick={() => navigate("/cashier")}
          className="w-9 h-9 flex items-center justify-center rounded-lg hover:bg-gray-100 transition-colors"
        >
          <ArrowLeft className="w-5 h-5" />
        </button>
        <div className="flex items-center">
          <h1 className="text-[20px] font-semibold tracking-tight">ProdFlow</h1>
          <div className="w-16 h-0.5 bg-accent ml-2"></div>
        </div>
      </div>

      {/* Centered Content */}
      <div className="max-w-[800px] mx-auto px-6 py-8">
        <div className="mb-6">
          <h2 className="text-[28px] font-semibold mb-2">Submit to Accountant</h2>
          <p className="text-[15px] text-muted-foreground">
            Review and submit completed entries for accounting approval
          </p>
        </div>

        {/* Entries Table */}
        <div className="border border-border rounded-lg overflow-hidden mb-6">
          <table className="w-full">
            <thead className="bg-gray-50">
              <tr>
                <th className="w-12 py-3 px-4"></th>
                <th className="text-left py-3 px-4 text-[11px] font-medium uppercase tracking-wide text-muted-foreground">
                  Description
                </th>
                <th className="text-left py-3 px-4 text-[11px] font-medium uppercase tracking-wide text-muted-foreground">
                  Vendor
                </th>
                <th className="text-left py-3 px-4 text-[11px] font-medium uppercase tracking-wide text-muted-foreground">
                  Invoice
                </th>
                <th className="text-right py-3 px-4 text-[11px] font-medium uppercase tracking-wide text-muted-foreground">
                  Amount
                </th>
              </tr>
            </thead>
            <tbody>
              {entries.map((entry, index) => (
                <tr
                  key={entry.id}
                  className={`border-t border-border ${
                    entry.checked ? "bg-white" : "bg-gray-50 opacity-50"
                  }`}
                >
                  <td className="py-3 px-4">
                    <button
                      onClick={() => toggleEntry(entry.id)}
                      className={`w-5 h-5 border-2 rounded flex items-center justify-center transition-colors ${
                        entry.checked
                          ? "bg-primary border-primary"
                          : "border-border hover:border-primary"
                      }`}
                    >
                      {entry.checked && <Check className="w-3 h-3 text-white" />}
                    </button>
                  </td>
                  <td className="py-3 px-4 text-[14px]">{entry.description}</td>
                  <td className="py-3 px-4 text-[14px] text-muted-foreground">
                    {entry.vendor}
                  </td>
                  <td className="py-3 px-4 text-[13px] text-muted-foreground font-mono">
                    {entry.invoiceNo}
                  </td>
                  <td className="py-3 px-4 text-right text-[15px] font-semibold tabular-nums">
                    ₹{entry.amount.toLocaleString("en-IN")}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {/* Total */}
        <div className="flex items-baseline justify-end gap-3 mb-6">
          <span className="text-[16px] text-muted-foreground uppercase tracking-wide">
            Total Amount
          </span>
          <div className="inline-block">
            <div className="text-[24px] font-semibold tabular-nums">
              ₹{totalAmount.toLocaleString("en-IN")}
            </div>
            <div className="h-1 bg-accent rounded-full mt-0.5"></div>
          </div>
        </div>

        {/* Note */}
        <div className="mb-8">
          <label className="block text-[12px] font-medium uppercase tracking-wide text-foreground mb-2">
            Note for Accountant (Optional)
          </label>
          <textarea
            value={note}
            onChange={(e) => setNote(e.target.value)}
            rows={4}
            className="w-full px-4 py-3 bg-input-background border border-border rounded-lg focus:outline-none focus:ring-2 focus:ring-primary transition-all resize-none"
            placeholder="Add context or special instructions..."
          />
        </div>

        {/* Submit Button */}
        <button
          onClick={handleSubmit}
          disabled={checkedEntries.length === 0}
          className="w-full py-4 bg-primary text-white rounded-lg font-semibold text-[16px] hover:opacity-90 transition-opacity disabled:opacity-50 disabled:cursor-not-allowed"
        >
          Submit {checkedEntries.length} entries · ₹
          {totalAmount.toLocaleString("en-IN")}
        </button>
      </div>
    </div>
  );
}
