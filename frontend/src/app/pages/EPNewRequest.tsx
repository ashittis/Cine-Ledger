import { useState } from "react";
import { useNavigate } from "react-router";
import { ArrowLeft, Upload } from "lucide-react";

const categories = [
  "Equipment",
  "Location",
  "Catering",
  "Transport",
  "Talent",
  "Props",
  "Wardrobe",
  "Other",
];

const urgencyLevels = [
  { label: "Normal", color: "bg-gray-100 text-gray-700" },
  { label: "Urgent", color: "bg-[#F59E0B] text-white" },
  { label: "Critical", color: "bg-[#DC2626] text-white" },
];

export function EPNewRequest() {
  const navigate = useNavigate();
  const [description, setDescription] = useState("");
  const [amount, setAmount] = useState("");
  const [selectedCategory, setSelectedCategory] = useState("");
  const [vendor, setVendor] = useState("");
  const [urgency, setUrgency] = useState("Normal");
  const [notes, setNotes] = useState("");

  const handleSubmit = (type: "submit" | "draft") => {
    if (type === "submit") {
      navigate("/ep");
    }
  };

  return (
    <div className="min-h-screen bg-white max-w-[390px] mx-auto flex flex-col">
      {/* Header */}
      <div className="flex items-center gap-3 px-4 py-4 border-b border-border">
        <button
          onClick={() => navigate("/ep")}
          className="w-9 h-9 flex items-center justify-center rounded-lg hover:bg-gray-100 transition-colors"
        >
          <ArrowLeft className="w-5 h-5" />
        </button>
        <h1 className="font-semibold text-[18px]">New Requirement</h1>
      </div>

      {/* Form - Scrollable */}
      <div className="flex-1 overflow-y-auto px-4 py-6 pb-32">
        <div className="space-y-6">
          {/* Description */}
          <div>
            <label className="block text-[12px] font-medium uppercase tracking-wide text-foreground mb-2">
              Description
            </label>
            <input
              type="text"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              className="w-full px-4 py-3 bg-input-background border border-border rounded-lg focus:outline-none focus:ring-2 focus:ring-primary transition-all"
              placeholder="What do you need?"
            />
          </div>

          {/* Amount */}
          <div>
            <label className="block text-[12px] font-medium uppercase tracking-wide text-foreground mb-2">
              Amount
            </label>
            <div className="relative">
              <span className="absolute left-4 top-1/2 -translate-y-1/2 text-[18px] font-semibold text-muted-foreground">
                ₹
              </span>
              <input
                type="text"
                value={amount}
                onChange={(e) => {
                  const val = e.target.value.replace(/[^0-9]/g, "");
                  setAmount(val);
                }}
                className="w-full pl-10 pr-4 py-3 text-[22px] font-semibold tabular-nums bg-input-background border border-border rounded-lg focus:outline-none focus:ring-2 focus:ring-primary transition-all"
                placeholder="0"
              />
            </div>
          </div>

          {/* Category Chips */}
          <div>
            <label className="block text-[12px] font-medium uppercase tracking-wide text-foreground mb-3">
              Category
            </label>
            <div className="flex gap-2 overflow-x-auto pb-2 -mx-4 px-4">
              {categories.map((cat) => (
                <button
                  key={cat}
                  onClick={() => setSelectedCategory(cat)}
                  className={`flex-shrink-0 px-4 py-2 rounded-full text-[13px] font-medium transition-all ${
                    selectedCategory === cat
                      ? "bg-primary text-white"
                      : "bg-gray-100 text-gray-700 hover:bg-gray-200"
                  }`}
                >
                  {cat}
                </button>
              ))}
            </div>
          </div>

          {/* Vendor */}
          <div>
            <label className="block text-[12px] font-medium uppercase tracking-wide text-foreground mb-2">
              Vendor
            </label>
            <input
              type="text"
              value={vendor}
              onChange={(e) => setVendor(e.target.value)}
              className="w-full px-4 py-3 bg-input-background border border-border rounded-lg focus:outline-none focus:ring-2 focus:ring-primary transition-all"
              placeholder="Vendor name"
            />
          </div>

          {/* Urgency Pills */}
          <div>
            <label className="block text-[12px] font-medium uppercase tracking-wide text-foreground mb-3">
              Urgency
            </label>
            <div className="flex gap-2">
              {urgencyLevels.map((level) => (
                <button
                  key={level.label}
                  onClick={() => setUrgency(level.label)}
                  className={`flex-1 py-2.5 rounded-lg text-[13px] font-semibold transition-all ${
                    urgency === level.label
                      ? level.color
                      : "bg-gray-100 text-gray-400 hover:text-gray-600"
                  }`}
                >
                  {level.label}
                </button>
              ))}
            </div>
          </div>

          {/* Notes */}
          <div>
            <label className="block text-[12px] font-medium uppercase tracking-wide text-foreground mb-2">
              Notes (Optional)
            </label>
            <textarea
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              rows={4}
              className="w-full px-4 py-3 bg-input-background border border-border rounded-lg focus:outline-none focus:ring-2 focus:ring-primary transition-all resize-none"
              placeholder="Additional details..."
            />
          </div>

          {/* File Drop Zone */}
          <div>
            <label className="block text-[12px] font-medium uppercase tracking-wide text-foreground mb-2">
              Attachments
            </label>
            <div className="border-2 border-dashed border-border rounded-lg p-8 text-center hover:border-primary transition-colors cursor-pointer">
              <Upload className="w-8 h-8 mx-auto mb-2 text-muted-foreground" />
              <p className="text-[14px] text-muted-foreground">
                Tap to upload files
              </p>
              <p className="text-[12px] text-muted-foreground mt-1">
                Invoices, quotes, etc.
              </p>
            </div>
          </div>
        </div>
      </div>

      {/* Sticky Footer */}
      <div className="fixed bottom-0 left-0 right-0 bg-white border-t border-border px-4 py-4 max-w-[390px] mx-auto w-full">
        <div className="flex gap-3">
          <button
            onClick={() => handleSubmit("draft")}
            className="flex-1 py-3 rounded-lg font-medium border border-border hover:bg-gray-50 transition-colors"
          >
            Save Draft
          </button>
          <button
            onClick={() => handleSubmit("submit")}
            className="flex-[2] py-3 rounded-lg font-medium bg-primary text-white hover:opacity-90 transition-opacity"
          >
            Send to Cashier
          </button>
        </div>
      </div>
    </div>
  );
}
